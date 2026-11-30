import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import {
  matches,
  matchParticipants,
  matchRaw,
  matchSkips,
  riotAccounts,
} from '../../src/db/schema.ts'
import { syncAccount } from '../../src/lib/match-sync.ts'
import { storeRiotMatch } from '../../src/lib/riot-match-write.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotClient } from '../../src/riot/client.ts'
import { createTestContext, createUser, type TestContext } from './helpers.ts'

/**
 * **Summoner's Rift only** (match-history.md §6, decided 2026-11-29).
 *
 * Arena, ARAM and everything else are not our concern, so a game on them is never stored. That is a
 * gate in the writer, not a filter on a list: it runs **before** any insert.
 *
 * Why it is a bug fix and not a tidy-up — observed 2026-11-29 for real:
 *
 * - Arena (`gameMode: CHERRY`, `mapId: 30`) sends **18** participants with `participantId` up to 18;
 * - `match_participant.slot` is checked `between 1 and 10`, so the insert **threw**;
 * - the throw propagated out of the sync into `unhandledRejection` → `process.exit(1)`;
 * - because the game was never recorded, the next drain fetched it again — a crash loop every minute,
 *   and a backfill that stopped at game #5 of 20.
 *
 * The refusal must therefore also be **remembered**, or every cycle pays a detail call to re-discard
 * the same Arena game forever.
 */

let ctx: TestContext

const START_MS = 1795780800000

/**
 * A payload with a chosen map and participant count. `participantId` is Riot's slot, which is why
 * an 18-player Arena game is exactly the case the old schema could not store.
 */
function payload({
  matchId,
  mapId,
  queueId = 440,
  participants = 10,
}: {
  matchId: string
  mapId: number
  queueId?: number
  participants?: number
}) {
  return {
    metadata: { dataVersion: '2', matchId, participants: [] },
    info: {
      gameStartTimestamp: START_MS,
      gameEndTimestamp: START_MS + 1_800_000,
      gameDuration: 1800,
      gameId: Number(matchId.split('_')[1]),
      queueId,
      mapId,
      gameType: 'MATCHED_GAME',
      gameVersion: '16.21.1.1',
      platformId: 'EUW1',
      participants: Array.from({ length: participants }, (_, index) => ({
        puuid: `puuid-${index + 1}`,
        teamId: index < participants / 2 ? 100 : 200,
        participantId: index + 1,
        championId: 101 + index,
        teamPosition: 'MIDDLE',
        win: index < participants / 2,
        kills: 1,
        deaths: 1,
        assists: 2,
        totalMinionsKilled: 100,
        neutralMinionsKilled: 4,
        goldEarned: 10_000,
        visionScore: 20,
      })),
    },
  }
}

const fake = (body: unknown): FakeRiotClient =>
  createFakeRiotClient({ matchIds: { body: ['EUW1_1'] }, match: () => ({ body }) })

const bucket = () => createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 })

async function seedAccount(): Promise<{ puuid: string }> {
  const userId = await createUser(ctx)
  const puuid = crypto.randomUUID()
  await ctx.db.insert(riotAccounts).values({
    id: crypto.randomUUID(),
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1' as Platform,
    puuid,
    archivedAt: null,
    createdAt: new Date(),
  })
  return { puuid }
}

const sync = (riot: FakeRiotClient, puuid: string) =>
  syncAccount({
    db: ctx.db,
    riot,
    bucket: bucket(),
    account: { riotAccountId: 'riot-account-1', puuid, platform: 'euw1' as Platform },
    since: null,
  })

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('storeRiotMatch — only the Rift', () => {
  test('an Arena game is refused before any insert, without throwing', async () => {
    const riot = fake(payload({ matchId: 'EUW1_1', mapId: 30, queueId: 1750, participants: 18 }))
    const detail = await riot.getMatch({ matchId: 'EUW1_1', platform: 'euw1' })

    expect(detail.ok).toBe(true)
    if (!detail.ok) return

    // the crash case: 18 participants against `slot between 1 and 10`
    const stored = await storeRiotMatch(ctx.db, detail.match, { raw: detail.raw })

    expect(stored).toMatchObject({ created: false, ignored: 'not_summoners_rift' })
    expect(await ctx.db.select().from(matches)).toHaveLength(0)
    expect(await ctx.db.select().from(matchParticipants)).toHaveLength(0)
    // §6: the gate runs before *any* insert, so the archive stays empty too — an Arena body is
    // not "half stored", it is not stored
    expect(await ctx.db.select().from(matchRaw)).toHaveLength(0)
  })

  test('a Rift game is stored like any other', async () => {
    const riot = fake(payload({ matchId: 'EUW1_2', mapId: 11 }))
    const detail = await riot.getMatch({ matchId: 'EUW1_2', platform: 'euw1' })
    if (!detail.ok) throw new Error('fixture did not parse')

    expect(await storeRiotMatch(ctx.db, detail.match, { raw: detail.raw })).toMatchObject({
      created: true,
      ignored: null,
    })
    expect(await ctx.db.select().from(matches)).toHaveLength(1)
  })
})

describe('syncAccount — an Arena game is remembered, not retried', () => {
  test('stores nothing, records the id, and the next walk spends no detail call', async () => {
    const { puuid } = await seedAccount()
    const riot = fake(payload({ matchId: 'EUW1_1', mapId: 30, queueId: 1750, participants: 18 }))

    const first = await sync(riot, puuid)

    expect(first.created).toBe(0)
    expect(first.error).toBeNull()
    // written down, so "never ask twice" holds for a game we chose not to keep
    const skips = await ctx.db.select().from(matchSkips)
    expect(skips.map((row) => row.matchId)).toEqual(['EUW1_1'])

    const callsAfterFirst = riot.calls.length
    const second = await sync(riot, puuid)

    expect(second.created).toBe(0)
    // one list call, and not one detail call: the skip list answered instead
    expect(riot.calls.length - callsAfterFirst).toBe(1)
  })

  test('a Rift game in the same window is still stored', async () => {
    const { puuid } = await seedAccount()
    const riot = fake(payload({ matchId: 'EUW1_1', mapId: 11, queueId: 710 }))

    expect(await sync(riot, puuid)).toMatchObject({ created: 1, error: null })

    const rows = await ctx.db.select().from(matches)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.queueId).toBe(710)
  })
})
