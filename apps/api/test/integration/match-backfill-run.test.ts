import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { and, eq, isNull } from 'drizzle-orm'
import { matchBackfillAccounts, matches, matchSkips, riotAccounts } from '../../src/db/schema.ts'
import { drainBackfills, runBackfill } from '../../src/lib/match-backfill-run.ts'
import { loadBackfill, startBackfill } from '../../src/lib/match-backfill-store.ts'
import { syncAccount } from '../../src/lib/match-sync.ts'
import { withMatchSyncLock } from '../../src/lib/match-sync-tick.ts'
import { createBus } from '../../src/realtime/bus.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotClient } from '../../src/riot/client.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * The worker that drains a queued backfill (match-history.md §4.5).
 *
 * It is *the same walk* as the hourly loop, called with `since: null`, `pageSize: X`, `maxPages: 1`,
 * so the properties worth proving are all about what that reuse buys:
 *
 * - one shared Flex game is fetched **once** for a whole team, not once per account (§4.4);
 * - an account that already holds its last X costs one list call and stores nothing;
 * - the chunk boundary is the **account**, because that is where the resumable state lives — a
 *   deploy between two accounts loses one walk, not the run;
 * - a 429 stops the chunk, records the error on that account and leaves the run resumable, rather
 *   than failing the request the captain made.
 */

let ctx: TestContext

const START_MS = 1795780800000 // 2026-11-27T12:00:00Z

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

/** A team of `accounts` members with one live account each, and a queued backfill. */
async function seedQueued(
  accounts: number,
  options: { games?: number } = {},
): Promise<{ teamId: string; captainId: string }> {
  const captainId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: captainId })
  await addMembership(ctx, { teamId, userId: captainId, role: 'captain' })

  for (let i = 0; i < accounts; i += 1) {
    const userId = i === 0 ? captainId : await createUser(ctx)
    if (i !== 0) await addMembership(ctx, { teamId, userId })

    await ctx.db.insert(riotAccounts).values({
      id: crypto.randomUUID(),
      userId,
      gameName: 'Test',
      tagLine: 'EUW',
      platform: 'euw1' as Platform,
      puuid: `puuid-${i + 1}`,
      archivedAt: null,
      createdAt: new Date(),
    })
  }

  await startBackfill(ctx.db, { teamId, userId: captainId, games: options.games ?? 20 })

  return { teamId, captainId }
}

function fakeRiot(matchIds: string[], options: Parameters<typeof createFakeRiotClient>[0] = {}) {
  return createFakeRiotClient({
    matchIds: { body: matchIds },
    match: (id) => ({ body: PAYLOAD(id) }),
    ...options,
  })
}

const run = (
  teamId: string,
  riot: FakeRiotClient,
  overrides: Partial<Parameters<typeof runBackfill>[0]> = {},
) =>
  runBackfill({
    db: ctx.db,
    client: ctx.client,
    riot,
    // generous: these tests count requests, they do not wait for the real budget
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    teamId,
    bus: createBus(),
    ...overrides,
  })

const listCalls = (riot: FakeRiotClient) =>
  riot.calls.filter((url) => url.includes('/by-puuid/')).length

const detailCalls = (riot: FakeRiotClient) =>
  riot.calls.filter((url) => /\/matches\/EUW1_/.test(url)).length

const pending = async (teamId: string) =>
  ctx.db
    .select({ id: matchBackfillAccounts.riotAccountId })
    .from(matchBackfillAccounts)
    .where(and(eq(matchBackfillAccounts.teamId, teamId), isNull(matchBackfillAccounts.doneAt)))

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('runBackfill — nothing to do', () => {
  test('the cycle lock being held is "ran: false", not a second walk', async () => {
    const { teamId } = await seedQueued(2)
    const riot = fakeRiot(['EUW1_1'])

    // somebody else (the hourly tick) is cycling
    const held = await withMatchSyncLock(ctx.client, async () => (await run(teamId, riot)).ran)

    expect(held).toBe(false)
    expect(riot.calls).toHaveLength(0)
  })

  test('a finished run walks nothing on a second call', async () => {
    const { teamId } = await seedQueued(2)
    const riot = fakeRiot(['EUW1_1'])
    await run(teamId, riot)

    const callsAfterFirst = riot.calls.length
    const again = await run(teamId, riot)

    expect(again).toMatchObject({ ran: true, accounts: 0, complete: true })
    expect(riot.calls).toHaveLength(callsAfterFirst)
  })

  test('a team that never queued anything is not an error', async () => {
    const captainId = await createUser(ctx)
    const teamId = await seedTeam(ctx, { createdBy: captainId })

    expect(await run(teamId, fakeRiot(['EUW1_1']))).toMatchObject({ ran: true, accounts: 0 })
  })
})

describe('runBackfill — the walk', () => {
  test('walks every account and reports the run complete', async () => {
    const { teamId } = await seedQueued(2)
    const riot = fakeRiot(['EUW1_1', 'EUW1_2'])

    const result = await run(teamId, riot)

    expect(result).toMatchObject({ ran: true, accounts: 2, complete: true })
    expect(await pending(teamId)).toHaveLength(0)
    expect((await loadBackfill(ctx.db, teamId))?.progress).toMatchObject({
      status: 'done',
      finished: 2,
      accountsRemaining: 0,
    })
  })

  test('one shared game costs one detail call for the whole team', async () => {
    const { teamId } = await seedQueued(3)
    const riot = fakeRiot(['EUW1_777'])

    await run(teamId, riot)

    // three accounts listed the same game; the second and third read our row instead of Riot's API
    expect(listCalls(riot)).toBe(3)
    expect(detailCalls(riot)).toBe(1)
  })

  test('an account that already holds its last games costs one list call and stores nothing', async () => {
    const { teamId } = await seedQueued(1)
    const riot = fakeRiot(['EUW1_777'])
    await run(teamId, riot)

    // the same window queued again, as a top-up would: the rows are pending, the data is not
    await ctx.db.update(matchBackfillAccounts).set({ doneAt: null })
    const replay = fakeRiot(['EUW1_777'])
    const result = await run(teamId, replay)

    expect(result).toMatchObject({ ran: true, accounts: 1, created: 0 })
    expect(listCalls(replay)).toBe(1)
    expect(detailCalls(replay)).toBe(0)
  })
})

describe('runBackfill — resumable and honest about it', () => {
  test('a single chunk leaves the rest pending and the run running', async () => {
    const { teamId } = await seedQueued(3)
    const riot = fakeRiot(['EUW1_777'])

    const first = await run(teamId, riot, { chunkAccounts: 1, maxChunks: 1 })

    expect(first).toMatchObject({ ran: true, accounts: 1, complete: false })
    expect(await pending(teamId)).toHaveLength(2)

    // a later call picks up exactly where the last one stopped
    const second = await run(teamId, riot, { chunkAccounts: 1, maxChunks: 1 })
    expect(second).toMatchObject({ ran: true, accounts: 1, complete: false })

    const third = await run(teamId, riot, { chunkAccounts: 1, maxChunks: 1 })
    expect(third).toMatchObject({ ran: true, accounts: 1, complete: true })
    expect(await pending(teamId)).toHaveLength(0)
  })

  test('one call drains an ordinary roster, chunk by chunk', async () => {
    const { teamId } = await seedQueued(4)
    const riot = fakeRiot(['EUW1_777'])

    // four accounts are four chunks, all inside the default budget of one call
    const result = await run(teamId, riot)

    expect(result).toMatchObject({ ran: true, accounts: 4, complete: true })
    expect(listCalls(riot)).toBe(4)
  })

  test('a call that runs out of chunks stops, and the rest of the run survives', async () => {
    const { teamId } = await seedQueued(4)
    const riot = fakeRiot(['EUW1_777'])

    const result = await run(teamId, riot, { chunkAccounts: 1, maxChunks: 2 })

    expect(result).toMatchObject({ ran: true, accounts: 2, complete: false })
    expect(await pending(teamId)).toHaveLength(2)
  })

  test('a 429 stops the chunk, names the error on that account, and keeps the run resumable', async () => {
    const { teamId } = await seedQueued(2)
    const riot = fakeRiot([], { matchIds: { status: 429, retryAfter: '2' } })

    const result = await run(teamId, riot)

    expect(result).toMatchObject({ ran: true, accounts: 0, complete: false })

    const rows = await ctx.db
      .select({ doneAt: matchBackfillAccounts.doneAt, lastError: matchBackfillAccounts.lastError })
      .from(matchBackfillAccounts)
      .where(eq(matchBackfillAccounts.teamId, teamId))

    // the account is still pending, and says why — not silently "not reached"
    expect(rows.every((row) => row.doneAt === null)).toBe(true)
    expect(rows.some((row) => row.lastError === 'rate_limited')).toBe(true)
    expect((await loadBackfill(ctx.db, teamId))?.progress.status).toBe('running')
  })

  test('requests spent are accumulated on the request, not on the progress rows', async () => {
    const { teamId } = await seedQueued(2)
    const riot = fakeRiot(['EUW1_1', 'EUW1_2'])

    await run(teamId, riot)

    const state = await loadBackfill(ctx.db, teamId)

    // two list calls + two detail calls: the shared game was fetched once
    expect(state?.requestsSpent).toBe(4)
    expect(state?.gamesStored).toBe(2)
  })
})

/**
 * Wiring: the process drains whatever teams have a running backfill (§4.5).
 *
 * The property that matters is **isolation** — one team's failure is that team's, not the cycle's.
 * A 429 or a dead key must not stop the other teams from being drained, exactly like the hourly
 * loop's rule that a per-account failure is not a cycle failure (§4.2).
 *
 * A platform outside our list is the cheapest way to make one team fail deterministically: the Riot
 * client refuses it with `bad_request` before a single request is spent.
 */
describe('drainBackfills', () => {
  test('drains every team that has a running backfill, and only those', async () => {
    const first = await seedQueued(2)
    const second = await seedQueued(1)
    // a third team that never asked
    const captainId = await createUser(ctx)
    const idleTeam = await seedTeam(ctx, { createdBy: captainId })
    await addMembership(ctx, { teamId: idleTeam, userId: captainId, role: 'captain' })

    const riot = fakeRiot(['EUW1_777'])
    const result = await drain(riot)

    expect(result).toMatchObject({ teams: 2, complete: 2, accounts: 3 })
    expect(await pending(first.teamId)).toHaveLength(0)
    expect(await pending(second.teamId)).toHaveLength(0)
    // two list calls + one detail call for the shared game, plus the second team's list call
    expect(listCalls(riot)).toBe(3)
  })

  test("one team's failure leaves the other teams drained", async () => {
    const broken = await seedQueued(1)
    const healthy = await seedQueued(1)

    // a platform the client does not know: refused before any request is made. That is a
    // `bad_request`, i.e. the account is written off (see `backfillRetryable`) rather than left
    // pending — either way it must not stop the other team from being served.
    await ctx.db
      .update(riotAccounts)
      .set({ platform: 'xx9' })
      .where(eq(riotAccounts.userId, broken.captainId))

    const result = await drain(fakeRiot(['EUW1_777']))

    // both runs are over: the broken one with an error on its account, the healthy one with games
    expect(result).toMatchObject({ teams: 2, complete: 2 })
    expect(await pending(healthy.teamId)).toHaveLength(0)

    const rows = await ctx.db
      .select({ lastError: matchBackfillAccounts.lastError })
      .from(matchBackfillAccounts)
      .where(eq(matchBackfillAccounts.teamId, broken.teamId))

    // the failure is recorded, not swallowed: that is the difference from "this team has no history"
    expect(rows.some((row) => row.lastError === 'bad_request')).toBe(true)
  })

  test('nothing queued is a normal, empty drain', async () => {
    const riot = fakeRiot(['EUW1_777'])

    expect(await drain(riot)).toMatchObject({ teams: 0, accounts: 0, requests: 0 })
    expect(riot.calls).toHaveLength(0)
  })
})

/** Same deps as `run`, minus the team: the drain finds the teams itself. */
const drain = (
  riot: FakeRiotClient,
  overrides: Partial<Parameters<typeof drainBackfills>[0]> = {},
) =>
  drainBackfills({
    db: ctx.db,
    client: ctx.client,
    riot,
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    bus: createBus(),
    ...overrides,
  })

/**
 * An account Riot will never serve (match-history.md §4.5).
 *
 * Observed for real on 2026-11-29: a stored puuid Riot answered with
 * `400 Bad Request - Exception decrypting <puuid>`. The account is permanently broken, and before
 * this rule the run retried it **every minute forever** — a request per retry, the run never
 * `done`, the page polling every 3 s, and the captain's buttons never coming back.
 *
 * A permanent refusal therefore **finishes** the account (keeping `lastError`, so it is visible) and
 * lets the run end. That is the difference between "this account has no history" and "this backfill
 * is still working".
 */
describe('runBackfill — an account Riot will never serve', () => {
  test('is finished with its error kept, so the run ends instead of retrying forever', async () => {
    const { teamId } = await seedQueued(2)

    // a platform the client refuses as `bad_request` without spending a request — the same kind
    // Riot returns for an undecryptable puuid
    const [broken] = await ctx.db.select({ id: riotAccounts.id }).from(riotAccounts).limit(1)
    await ctx.db
      .update(riotAccounts)
      .set({ platform: 'xx9' })
      .where(eq(riotAccounts.id, broken?.id ?? ''))

    const result = await run(teamId, fakeRiot(['EUW1_777']))

    // both accounts are finished: one walked, one written off — the run is over, which is the point
    expect(result).toMatchObject({ ran: true, accounts: 2, complete: true })
    expect((await loadBackfill(ctx.db, teamId))?.progress.status).toBe('done')

    const rows = await ctx.db
      .select({ doneAt: matchBackfillAccounts.doneAt, lastError: matchBackfillAccounts.lastError })
      .from(matchBackfillAccounts)
      .where(eq(matchBackfillAccounts.teamId, teamId))

    const writtenOff = rows.find((row) => row.lastError === 'bad_request')
    expect(writtenOff?.doneAt).not.toBeNull()
  })

  test('a transient failure still leaves the account pending', async () => {
    const { teamId } = await seedQueued(1)
    const riot = fakeRiot([], { matchIds: { status: 429, retryAfter: '2' } })

    expect(await run(teamId, riot)).toMatchObject({ ran: true, accounts: 0, complete: false })
    expect(await pending(teamId)).toHaveLength(1)
  })
})

/**
 * **"The last 20" means twenty stored Rift games** (decided 2026-11-29).
 *
 * Riot's id list cannot say what map a game was played on, so the number in the list is not the
 * number we keep: asking for 20 and listing 20 gives 18 stored when two of them were Arena. The goal
 * therefore counts **games we keep** (`known + created`), and the walk keeps paging past the
 * discards until it has them.
 *
 * The cost is honest and worth stating: finding 20 Rift games in a history that is half ARAM means
 * fetching ~40 details. We cannot know before fetching, and quietly returning 12 would be worse.
 */

/** A payload on a chosen map: map 11 is the Rift, 30 is Arena (18 participants, as Riot sends it). */
function payloadOn(mapId: number, matchId: string) {
  const arena = mapId !== 11
  const size = arena ? 18 : 10

  return {
    metadata: { dataVersion: '2', matchId, participants: [] },
    info: {
      gameStartTimestamp: START_MS,
      gameEndTimestamp: START_MS + 1_800_000,
      gameDuration: 1800,
      gameId: Number(matchId.split('_')[1]),
      queueId: arena ? 1750 : 440,
      mapId,
      gameType: 'MATCHED_GAME',
      gameVersion: '16.21.1.1',
      platformId: 'EUW1',
      participants: Array.from({ length: size }, (_, index) => ({
        puuid: `puuid-${index + 1}`,
        teamId: index < size / 2 ? 100 : 200,
        participantId: index + 1,
        championId: 101 + index,
        teamPosition: 'MIDDLE',
        win: index < size / 2,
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

describe('runBackfill — twenty means twenty Rift games', () => {
  test('stores 20 Rift games even when the newest ids include Arena', async () => {
    const { teamId } = await seedQueued(1)

    // explicit, not clever: 30 ids where #3, #6 … #30 are Arena — 20 Rift games, 10 thrown away
    const history = Array.from({ length: 30 }, (_, index) => ({
      id: `EUW1_${index + 1}`,
      mapId: (index + 1) % 3 === 0 ? 30 : 11,
    }))
    const riot = createFakeRiotClient({
      matchIds: { body: history.map((entry) => entry.id) },
      match: (id) => ({
        body: payloadOn(history.find((entry) => entry.id === id)?.mapId ?? 11, id),
      }),
    })

    const result = await run(teamId, riot)

    expect(result).toMatchObject({ ran: true, complete: true })
    // twenty stored, not eighteen — the whole point
    expect((await ctx.db.select().from(matches)).length).toBe(20)

    // the discards are recorded, so a second run does not pay for them again. **Nine, not ten**:
    // the walk stops the moment the twentieth Rift game lands, so the Arena game at the very end of
    // the list is never fetched at all. Not fetching the tail is exactly what a goal buys.
    const skips = await ctx.db.select().from(matchSkips)
    expect(skips).toHaveLength(9)
    expect(skips.every((row) => row.reason === 'not_summoners_rift')).toBe(true)
  })

  test('pages past a page that holds too few Rift games to reach the goal', async () => {
    // the goal lives in the walk, and the walk needs nothing from the team but a stored account
    await seedQueued(1)

    // alternating Rift/Arena, so ten ids per page yield only five kept
    const history = Array.from({ length: 40 }, (_, index) => ({
      id: `EUW1_${index + 1}`,
      mapId: (index + 1) % 2 === 0 ? 30 : 11,
    }))
    const riot = createFakeRiotClient({
      matchIds: { body: history.map((entry) => entry.id) },
      match: (id) => ({
        body: payloadOn(history.find((entry) => entry.id === id)?.mapId ?? 11, id),
      }),
    })

    // the goal lives in the walk, so this pins it directly: 10-per-page, 5 pages, goal 20
    const walked = await syncAccount({
      db: ctx.db,
      riot,
      bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
      account: { riotAccountId: 'riot-account-1', puuid: 'puuid-1', platform: 'euw1' as Platform },
      since: null,
      pageSize: 10,
      maxPages: 5,
      goal: 20,
    })

    // twenty kept, nineteen discarded: the goal is met on id #39, so #40 is never fetched. Every id
    // the walk *did* visit is accounted for as kept or discarded — nothing vanishes silently.
    expect(walked.created).toBe(20)
    expect(walked.created + walked.ignored).toBe(39)
    // 40 ids in pages of ten: the goal is only reachable after the fourth page
    expect(listCalls(riot)).toBe(4)
  })
})
