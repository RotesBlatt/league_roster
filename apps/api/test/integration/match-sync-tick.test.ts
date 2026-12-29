import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import {
  accountSyncs,
  riotAccounts,
  tournamentCodes,
  tournamentGames,
  tournaments,
} from '../../src/db/schema.ts'
import { runMatchSyncTick, withMatchSyncLock } from '../../src/lib/match-sync-tick.ts'
import { storeRiotMatch } from '../../src/lib/riot-match-write.ts'
import { createBus } from '../../src/realtime/bus.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotClient } from '../../src/riot/client.ts'
import type { RiotMatch } from '../../src/riot/mappers.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * One cycle of the hourly loop (match-history.md §4.1, §4.2): who is walked, in what order, and what
 * happens when Riot says no halfway through.
 *
 * Three properties, and the second and third are the ones a naive loop gets wrong:
 *
 * 1. every due account is walked and its state written;
 * 2. **a global failure stops the cycle** — continuing after a 429 spends the budget that just ran
 *    out and turns one rate-limit into a storm (§4.2);
 * 3. **a global failure is not the account's fault** — the counter that drives back-off must not
 *    blame a player for our expired key (§4.2, §5).
 */

let ctx: TestContext

const START_MS = 1795780800000 // 2026-11-27T12:00:00Z
const START = new Date(START_MS)

const PAYLOAD = (matchId: string) => ({
  metadata: { dataVersion: '2', matchId, participants: [] },
  info: {
    gameStartTimestamp: START_MS,
    gameEndTimestamp: START_MS + 1_800_000,
    gameDuration: 1800,
    gameId: Number(matchId.split('_')[1]),
    queueId: 440,
    mapId: 11,
    gameType: 'MATCHED_GAME',
    gameVersion: '16.21.1.1',
    platformId: 'EUW1',
    participants: Array.from({ length: 10 }, (_, index) => ({
      puuid: `puuid-${index + 1}`,
      teamId: index < 5 ? 100 : 200,
      participantId: index + 1,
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
})

/** Our shape for a game the account loop is meant to have stored already. */
const storedMatch = (riotMatchId: string): RiotMatch => ({
  riotMatchId,
  platformId: 'EUW1',
  gameStartAt: START,
  gameEndAt: new Date(START_MS + 1_800_000),
  durationSeconds: 1800,
  queueId: 0,
  mapId: 11,
  gameType: 'CUSTOM_GAME',
  gameVersion: '16.21.1.1',
  participants: Array.from({ length: 10 }, (_, index) => ({
    puuid: `puuid-${index + 1}`,
    side: index < 5 ? 100 : 200,
    slot: index + 1,
    championId: 101 + index,
    teamPosition: 'MIDDLE',
    win: index < 5,
    kills: 1,
    deaths: 1,
    assists: 2,
    cs: 104,
    goldEarned: 10_000,
    visionScore: 20,
  })),
})

const detailCalls = (riot: FakeRiotClient) =>
  riot.calls.filter((url) => url.includes('/lol/match/v5/matches/') && !url.includes('/by-puuid/'))

/** An account whose owner is an active member of a team — the only kind that is ever due. */
async function seedAccount(puuid: string): Promise<string> {
  const userId = await createUser(ctx)
  const id = crypto.randomUUID()

  await ctx.db.insert(riotAccounts).values({
    id,
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1' as Platform,
    puuid,
    // a fresh snapshot: the match-walk tests do not also exercise the daily refresh
    fetchedAt: START,
    createdAt: new Date(),
  })

  const teamId = await seedTeam(ctx, { createdBy: userId })
  await addMembership(ctx, { teamId, userId })

  return id
}

function tick(
  riot: FakeRiotClient,
  overrides: Partial<Parameters<typeof runMatchSyncTick>[0]> = {},
) {
  return runMatchSyncTick({
    db: ctx.db,
    client: ctx.client,
    riot,
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    now: START,
    bus: createBus(),
    ...overrides,
  })
}

const states = () => ctx.db.select().from(accountSyncs)

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('runMatchSyncTick — a normal cycle', () => {
  test('walks every due account and writes its state', async () => {
    await seedAccount('puuid-1')
    await seedAccount('puuid-2')

    const riot = createFakeRiotClient({
      matchIds: { body: ['EUW1_777'] },
      match: (matchId) => ({ body: PAYLOAD(matchId) }),
    })
    const result = await tick(riot)

    expect(result.ran).toBe(true)
    if (!result.ran) return

    expect(result.accounts).toBe(2)
    // the second walk finds the game the first one stored — one detail call, one insert
    expect(result.created).toBe(1)
    expect(result.fetched).toBe(1)
    expect(result.known).toBe(1)
    // one list call per account, one detail call for the game the first of them stored
    expect(result.requests).toBe(3)
    expect(detailCalls(riot)).toHaveLength(1)

    const rows = await states()
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.lastError === null)).toBe(true)
    expect(rows.every((row) => row.newestMatchStartAt !== null)).toBe(true)
  })

  test('a second tick straight away walks nobody, and asks Riot nothing', async () => {
    await seedAccount('puuid-1')
    await tick(createFakeRiotClient({ matchIds: { body: [] } }))

    const riot = createFakeRiotClient({ matchIds: { body: ['EUW1_999'] } })
    const result = await tick(riot)

    expect(result.ran).toBe(true)
    if (!result.ran) return

    expect(result.accounts).toBe(0)
    expect(riot.calls).toHaveLength(0)
  })
})

describe('runMatchSyncTick — when Riot says no', () => {
  test('a 429 stops the cycle and blames no account (§4.2)', async () => {
    await seedAccount('puuid-1')
    await seedAccount('puuid-2')

    const riot = createFakeRiotClient({ matchIds: { status: 429, retryAfter: '30' } })
    const result = await tick(riot)

    expect(result.ran).toBe(true)
    if (!result.ran) return

    expect(result.error).toEqual({ kind: 'rate_limited', retryAfterSeconds: 30 })
    // the second account was never walked: one list call, not two
    expect(riot.calls).toHaveLength(1)
    expect(result.accounts).toBe(1)

    const rows = await states()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.lastError).toBe('rate_limited')
    // deferred, not failed — a dead key must not back a player's sync off to sixteen hours
    expect(rows[0]?.consecutiveFailures).toBe(0)
    // and the cursor is untouched, so the next cycle resumes exactly here
    expect(rows[0]?.newestMatchStartAt).toBeNull()
  })

  test('a per-account failure counts, and the cycle carries on to the next account', async () => {
    await seedAccount('puuid-1')
    await seedAccount('puuid-2')

    // a puuid Riot will not list is this account's problem, not the cycle's
    const riot = createFakeRiotClient({ matchIds: { status: 404 } })
    const result = await tick(riot)

    expect(result.ran).toBe(true)
    if (!result.ran) return

    expect(result.error).toBeNull()
    expect(result.accounts).toBe(2)
    expect(riot.calls).toHaveLength(2)

    const rows = await states()
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.consecutiveFailures)).toEqual([1, 1])
    expect(rows.map((row) => row.lastError)).toEqual(['not_found', 'not_found'])
  })
})

describe('withMatchSyncLock — one cycle at a time', () => {
  test('a second tick while one is running does not run (§4.1)', async () => {
    await seedAccount('puuid-1')

    const riot = createFakeRiotClient({ matchIds: { body: [] } })
    // the outer call is the instance that already holds the lock; the inner one is the second
    // instance waking up on the same minute, and it is the one that must be refused
    const inner = await withMatchSyncLock(ctx.client, () => tick(riot))

    expect(inner).toEqual({ ran: false })
    // not even a list call: the whole cycle was skipped, not queued behind the first
    expect(riot.calls).toHaveLength(0)
  })

  test('holds the key: an inner attempt is refused, not blocked and not run', async () => {
    const inner = await withMatchSyncLock(ctx.client, () =>
      // a second instance would do exactly this, from another connection
      withMatchSyncLock(ctx.client, async () => 'ran'),
    )

    expect(inner).toBeNull()
  })

  test('the lock is released afterwards, so the next cycle runs', async () => {
    await withMatchSyncLock(ctx.client, async () => 'first')

    expect(await withMatchSyncLock(ctx.client, async () => 'second')).toBe('second')
  })
})

/**
 * Tournament codes in the same cycle (match-history.md §4.7).
 *
 * One call per known code per cycle — cheap enough to ride along, and the reason a recorded code
 * eventually becomes games. Two rules: a link nothing can move costs one request, and **a code we
 * cannot query degrades on its own** without taking the account sync down with it.
 */
describe('runMatchSyncTick — tournament codes', () => {
  /** A code whose tournament owns the one stored game. */
  async function seedCode(): Promise<void> {
    const userId = await createUser(ctx)
    const teamId = await seedTeam(ctx, { createdBy: userId })
    const tournamentId = crypto.randomUUID()

    await ctx.db.insert(tournaments).values({
      id: tournamentId,
      teamId,
      name: 'Prime League',
      platformId: 'euw1',
      kind: 'tournament',
      createdAt: new Date(),
    })
    await ctx.db
      .insert(tournamentCodes)
      .values({ code: 'EUW1-CODE', tournamentId, platformId: 'euw1' })
  }

  test('a recorded code is polled and its game is linked', async () => {
    await seedCode()
    // the account loop already stored this game; the poll must link it, not re-fetch it
    await storeRiotMatch(ctx.db, storedMatch('EUW1_7123456789'), { now: START, raw: {} })

    const riot = createFakeRiotClient({
      matchIds: { body: [] },
      tournamentGameIds: { body: [7123456789] },
    })
    const result = await tick(riot)

    expect(result.ran).toBe(true)
    if (!result.ran) return

    expect(result.codes).toBe(1)
    expect(result.tournamentLinked).toBe(1)
    expect(await ctx.db.select().from(tournamentGames)).toHaveLength(1)
  })

  test('a code we cannot query does not stop the cycle', async () => {
    await seedCode()
    await seedAccount('puuid-account')

    const riot = createFakeRiotClient({
      matchIds: { body: ['EUW1_777'] },
      match: (matchId) => ({ body: PAYLOAD(matchId) }),
      // no provider registered, or a development key: the expected state (§4.7)
      tournamentGameIds: { status: 403 },
    })
    const result = await tick(riot)

    expect(result.ran).toBe(true)
    if (!result.ran) return

    // the accounts still synced, and the cycle did not report a failure
    expect(result.created).toBe(1)
    expect(result.error).toBeNull()
    expect(result.tournamentLinked).toBe(0)
    expect(result.tournamentErrors).toBe(1)
  })
})
