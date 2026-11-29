import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { matches, matchParticipants, matchSkips, riotAccounts } from '../../src/db/schema.ts'
import { syncAccount } from '../../src/lib/match-sync.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotClient } from '../../src/riot/client.ts'
import { createTestContext, createUser, type TestContext } from './helpers.ts'

/**
 * A game our schema cannot hold (match-history.md §6, B4).
 *
 * Observed 2026-11-29 as an outage, not a bug report: an Arena game's 18 participants violated
 * `match_participant.slot between 1 and 10`, the insert **threw**, the throw reached
 * `unhandledRejection`, and `process.exit(1)` took the API down — every minute, because the game was
 * never recorded and the next drain fetched it again.
 *
 * The map gate (§6) removes that particular payload, but not the class: **one payload whose shape we
 * did not predict must never be able to end the process.** The rules here:
 *
 * - an **integrity** failure (the data does not fit our columns) is that game's problem: skip it,
 *   record it, keep walking;
 * - anything else (connection lost, query cancelled) is ours and must still stop the walk, because
 *   skipping on an outage would silently discard games that would have stored fine.
 */

let ctx: TestContext

const START_MS = 1795780800000

/**
 * A valid Summoner's Rift payload whose `participantId` is 0 — Riot-shaped enough to parse, and
 * impossible for `slot between 1 and 10` to accept. The cheapest honest way to reach a constraint we
 * do not control.
 */
const unstoreable = {
  metadata: { dataVersion: '2', matchId: 'EUW1_1', participants: [] },
  info: {
    gameStartTimestamp: START_MS,
    gameEndTimestamp: START_MS + 1_800_000,
    gameDuration: 1800,
    gameId: 1,
    queueId: 440,
    mapId: 11,
    gameType: 'MATCHED_GAME',
    gameVersion: '16.21.1.1',
    platformId: 'EUW1',
    participants: Array.from({ length: 10 }, (_, index) => ({
      puuid: `puuid-${index + 1}`,
      teamId: index < 5 ? 100 : 200,
      // 0 instead of 1..10: valid JSON, invalid row
      participantId: index === 0 ? 0 : index + 1,
      championId: 101 + index,
      teamPosition: 'MIDDLE',
      win: index < 5,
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

const fake = (body: unknown): FakeRiotClient =>
  createFakeRiotClient({ matchIds: { body: ['EUW1_1'] }, match: () => ({ body }) })

async function seedAccount(): Promise<{ puuid: string }> {
  const userId = await createUser(ctx)
  const puuid = 'puuid-1'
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
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    account: { riotAccountId: 'riot-account-1', puuid, platform: 'euw1' as Platform },
    since: null,
  })

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('syncAccount — a game we cannot store', () => {
  test('is skipped and recorded instead of throwing', async () => {
    const { puuid } = await seedAccount()

    const result = await sync(fake(unstoreable), puuid)

    // the whole point: a value came back, the process is alive, and the game was accounted for
    expect(result).toMatchObject({ created: 0, unstoreable: 1, error: null })
    expect(await ctx.db.select().from(matches)).toHaveLength(0)
    expect(await ctx.db.select().from(matchParticipants)).toHaveLength(0)

    const skips = await ctx.db.select().from(matchSkips)
    expect(skips).toHaveLength(1)
    expect(skips[0]).toMatchObject({ matchId: 'EUW1_1', reason: 'unstoreable' })
  })

  test('is never asked for again — the record is what stops the crash loop', async () => {
    const { puuid } = await seedAccount()
    const riot = fake(unstoreable)

    await sync(riot, puuid)
    const callsAfterFirst = riot.calls.length
    await sync(riot, puuid)

    // one list call and not one detail call: the skip list answered instead
    expect(riot.calls.length - callsAfterFirst).toBe(1)
  })

  test('a storeable game in the same window is still stored', async () => {
    const { puuid } = await seedAccount()

    // the same payload with the slot fixed: this one fits the schema
    const good = {
      ...unstoreable,
      info: {
        ...unstoreable.info,
        matchId: 'EUW1_2',
        participants: unstoreable.info.participants.map((entry) => ({
          ...entry,
          participantId: entry.participantId === 0 ? 1 : entry.participantId,
        })),
      },
    }

    // both ids in the same window: the bad one must not stop the walk before the good one lands
    const riot = createFakeRiotClient({
      matchIds: { body: ['EUW1_1', 'EUW1_2'] },
      match: (id) => ({ body: id === 'EUW1_1' ? unstoreable : good }),
    })

    expect(await sync(riot, puuid)).toMatchObject({ unstoreable: 1, created: 1 })
    expect(await ctx.db.select().from(matches)).toHaveLength(1)
  })
})
