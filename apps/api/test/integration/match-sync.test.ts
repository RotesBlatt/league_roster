import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { eq } from 'drizzle-orm'
import {
  accountSyncs,
  matches,
  matchParticipants,
  matchSkips,
  riotAccounts,
} from '../../src/db/schema.ts'
import { recordSkippedMatches } from '../../src/lib/match-skip.ts'
import { syncAccount } from '../../src/lib/match-sync.ts'
import { createTokenBucket, type TokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotClient } from '../../src/riot/client.ts'
import { createTestContext, createUser, type TestContext } from './helpers.ts'

/**
 * `syncAccount` — one account's window, walked (match-history.md §4.3, §4.4).
 *
 * The two numbers this whole feature turns on:
 *
 * - **one detail call per game, not per account** — five of ours in one Flex game costs five list
 *   calls and *one* detail call, because the probe runs before the fetch (§4.4);
 * - **zero calls for a game already stored** — a second walk of the same window asks Riot for
 *   nothing at all, which is what makes an hourly cadence affordable (§4.2).
 *
 * Every test below counts URLs out of the fake client, because "we saved a request" is only true if
 * something asserts the request was not made.
 */

let ctx: TestContext

const START_MS = 1795780800000 // 2026-11-27T12:00:00Z
const FETCHED_AT = new Date(START_MS + 5 * 60_000)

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

const account = (puuid = 'puuid-1') => ({
  riotAccountId: 'riot-account-1',
  puuid,
  platform: 'euw1' as Platform,
})

/** Every request the fake saw, split into the two kinds the budget counts. */
const detailCalls = (riot: FakeRiotClient) =>
  riot.calls.filter((url) => url.includes('/lol/match/v5/matches/') && !url.includes('/by-puuid/'))
const listCalls = (riot: FakeRiotClient) => riot.calls.filter((url) => url.includes('/by-puuid/'))

/** A bucket that never refuses, so the walk is tested without waiting; it still counts its asks. */
function countingBucket(): { bucket: TokenBucket; takes: number } {
  const real = createTokenBucket({ capacity: 10_000, refillPerSecond: 10_000 })
  const state = { takes: 0 }

  return {
    get takes() {
      return state.takes
    },
    bucket: {
      take: () => {
        state.takes += 1
        return real.take()
      },
      get available() {
        return real.available
      },
    },
  }
}

/** A fake that lists `ids` and can answer each detail, or refuse it. */
function fakeRiot(ids: string[], options: { refuse?: (matchId: string) => unknown } = {}) {
  return createFakeRiotClient({
    matchIds: { body: ids },
    match: (matchId) => {
      const refused = options.refuse?.(matchId)
      if (refused !== undefined) return refused as never
      return { body: PAYLOAD(matchId) }
    },
  })
}

async function walk(
  riot: FakeRiotClient,
  overrides: Partial<Parameters<typeof syncAccount>[0]> = {},
) {
  const counter = countingBucket()
  const result = await syncAccount({
    db: ctx.db,
    riot,
    bucket: counter.bucket,
    account: account(),
    since: null,
    now: FETCHED_AT,
    ...overrides,
  })

  return { result, takes: counter.takes }
}

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('syncAccount — the first walk', () => {
  test('two new games: two detail calls, two stored, ten participants each', async () => {
    const riot = fakeRiot(['EUW1_2', 'EUW1_1'])
    const { result, takes } = await walk(riot)

    expect(result).toEqual({
      fetched: 2,
      created: 2,
      createdQueues: [440, 440],
      createdMatchIds: ['EUW1_2', 'EUW1_1'],
      known: 0,
      skipped: 0,
      ignored: 0,
      requests: 3,
      missing: [],
      unstoreable: 0,
      partial: false,
      error: null,
    })
    expect(detailCalls(riot)).toHaveLength(2)
    // one list call plus one detail per new game — no request is spent invisible
    expect(takes).toBe(3)

    expect(await ctx.db.select().from(matches)).toHaveLength(2)
    expect(await ctx.db.select().from(matchParticipants)).toHaveLength(20)
  })
})

describe('syncAccount — a puuid Riot refuses (B3)', () => {
  test('re-resolves the Riot ID and retries the page instead of giving up', async () => {
    const userId = await createUser(ctx)
    const [row] = await ctx.db
      .insert(riotAccounts)
      .values({
        id: crypto.randomUUID(),
        userId,
        gameName: 'RotesBlatt',
        tagLine: '401',
        platform: 'euw1',
        puuid: 'puuid-stale',
        createdAt: new Date(START_MS),
      })
      .returning({ id: riotAccounts.id })

    // the tick left the account written off; a heal must take that back, or the page keeps saying
    // "unreadable" about an account that just synced fine
    await ctx.db
      .insert(accountSyncs)
      .values({ riotAccountId: row!.id, lastError: 'bad_request', consecutiveFailures: 2 })

    const riot = createFakeRiotClient({
      // the Riot ID still resolves, to a *different* puuid and Riot's canonical label — the B3 case
      account: { body: { puuid: 'puuid-fresh', gameName: 'Rotes Blatt', tagLine: '401' } },
      matchIds: (url) => (url.includes('puuid-fresh') ? { body: ['EUW1_1'] } : { status: 400 }),
      match: { body: PAYLOAD('EUW1_1') },
    })

    const { result } = await walk(riot, {
      account: { riotAccountId: row!.id, puuid: 'puuid-stale', platform: 'euw1' as Platform },
    })

    expect(result.error).toBeNull()
    expect(result.created).toBe(1)

    // the stored identity is repaired, not written off — including the current name Riot gave
    const [repaired] = await ctx.db
      .select({
        puuid: riotAccounts.puuid,
        gameName: riotAccounts.gameName,
        reResolvedAt: riotAccounts.reResolvedAt,
      })
      .from(riotAccounts)
      .where(eq(riotAccounts.id, row!.id))
    expect(repaired?.puuid).toBe('puuid-fresh')
    expect(repaired?.gameName).toBe('Rotes Blatt')
    // the badge reads this, so a repair must never be silent
    expect(repaired?.reResolvedAt?.getTime()).toBe(FETCHED_AT.getTime())

    const [sync] = await ctx.db
      .select({
        lastError: accountSyncs.lastError,
        consecutiveFailures: accountSyncs.consecutiveFailures,
      })
      .from(accountSyncs)
      .where(eq(accountSyncs.riotAccountId, row!.id))
    expect(sync).toEqual({ lastError: null, consecutiveFailures: 0 })

    // one refused list call, one lookup, one healed list call (summoner/league also say "by-puuid\")
    expect(
      riot.calls.filter((url) => url.includes('/lol/match/v5/matches/by-puuid/')),
    ).toHaveLength(2)
    expect(riot.calls.some((url) => url.includes('/riot/account/v1/'))).toBe(true)
  })
})

describe('syncAccount — the second walk costs nothing', () => {
  test('a re-run of the same window fetches no detail and inserts nothing', async () => {
    await walk(fakeRiot(['EUW1_2', 'EUW1_1']))

    const riot = fakeRiot(['EUW1_2', 'EUW1_1'])
    const { result, takes } = await walk(riot)

    expect(result).toEqual({
      fetched: 0,
      created: 0,
      createdQueues: [],
      createdMatchIds: [],
      known: 2,
      skipped: 0,
      ignored: 0,
      requests: 1,
      missing: [],
      unstoreable: 0,
      partial: false,
      error: null,
    })
    // the probe answered both, so the only request left is the list call itself
    expect(detailCalls(riot)).toHaveLength(0)
    expect(takes).toBe(1)
  })

  test('five accounts in one Flex game cost exactly one detail call (§4.4)', async () => {
    const ids = ['EUW1_777']
    let details = 0

    for (let index = 1; index <= 5; index += 1) {
      const riot = fakeRiot(ids)
      const { result } = await walk(riot, { account: account(`puuid-${index}`) })

      expect(result.created + result.known).toBe(1)
      details += detailCalls(riot).length
    }

    expect(details).toBe(1)
    expect(await ctx.db.select().from(matches)).toHaveLength(1)
  })
})

describe('syncAccount — where the window starts and ends', () => {
  test('`startTime` is the cursor minus a margin, so a boundary game is never missed', async () => {
    const riot = fakeRiot([])
    const since = new Date(START_MS + 10 * 60_000)

    await walk(riot, { since })

    const [first] = listCalls(riot)
    const sent = new URL(first!).searchParams.get('startTime')
    // an hour of margin, in epoch seconds — the unit the query takes
    expect(sent).toBe(String(Math.floor((since.getTime() - 3_600_000) / 1000)))
  })

  test('a first sync sends no startTime at all — "from now on" is not "from the epoch"', async () => {
    const riot = fakeRiot([])
    await walk(riot, { since: null })

    const [first] = listCalls(riot)
    expect(new URL(first!).searchParams.has('startTime')).toBe(false)
  })

  test('a page that contains a known id ends the walk — ids are newest first', async () => {
    // EUW1_9 is stored; the list is newest-first, so everything after it is old news too
    await walk(fakeRiot(['EUW1_9']))

    const riot = fakeRiot(['EUW1_1', 'EUW1_9'])
    const { result } = await walk(riot, { pageSize: 2 })

    expect(result.created).toBe(1)
    expect(result.known).toBe(1)
    expect(listCalls(riot)).toHaveLength(1)
    expect(detailCalls(riot)).toHaveLength(1)
  })

  test('`maxPages` stops a pathological account and says it was partial (§4.3)', async () => {
    const riot = fakeRiot(['EUW1_4', 'EUW1_3', 'EUW1_2', 'EUW1_1'])
    const { result } = await walk(riot, { pageSize: 2, maxPages: 1 })

    expect(result.partial).toBe(true)
    expect(result.created).toBe(2)
    expect(listCalls(riot)).toHaveLength(1)
  })

  test('a short page is the end of the window, not a partial success', async () => {
    const riot = fakeRiot(['EUW1_2', 'EUW1_1'])
    const { result } = await walk(riot, { pageSize: 100 })

    expect(result.partial).toBe(false)
    expect(listCalls(riot)).toHaveLength(1)
  })
})

describe('syncAccount — Riot saying no', () => {
  test('a 404 detail is reported, not retried, and the rest of the page still lands (§4.3)', async () => {
    const riot = fakeRiot(['EUW1_3', 'EUW1_2', 'EUW1_1'], {
      refuse: (matchId) => (matchId === 'EUW1_2' ? { status: 404 } : undefined),
    })
    const { result } = await walk(riot)

    expect(result.missing).toEqual(['EUW1_2'])
    expect(result.created).toBe(2)
    expect(result.fetched).toBe(2)
    expect(result.error).toBeNull()
    expect(await ctx.db.select().from(matches)).toHaveLength(2)
  })

  test('429 stops the walk with a value, and no further request is made (§4.2)', async () => {
    const riot = fakeRiot(['EUW1_3', 'EUW1_2', 'EUW1_1'], {
      refuse: (matchId) => (matchId === 'EUW1_2' ? { status: 429, retryAfter: '30' } : undefined),
    })
    const { result } = await walk(riot)

    expect(result.error).toEqual({ kind: 'rate_limited', retryAfterSeconds: 30 })
    expect(result.partial).toBe(true)
    // EUW1_3 landed, EUW1_2 was refused, and EUW1_1 was never asked for
    expect(result.created).toBe(1)
    expect(detailCalls(riot)).toHaveLength(2)
  })

  test('a failed list call is a value too, and nothing is fetched', async () => {
    const riot = createFakeRiotClient({ matchIds: { status: 500 } })
    const { result } = await walk(riot)

    expect(result.error).toEqual({ kind: 'unavailable' })
    expect(result.partial).toBe(true)
    expect(detailCalls(riot)).toHaveLength(0)
  })
})

describe('syncAccount — the skip list', () => {
  test('a 404 is recorded, so the next walk never asks for it again (§4.3)', async () => {
    const first = fakeRiot(['EUW1_1'], { refuse: () => ({ status: 404 }) })
    const one = await walk(first)

    expect(one.result.missing).toEqual(['EUW1_1'])
    expect(one.result.skipped).toBe(0)

    const rows = await ctx.db.select().from(matchSkips)
    expect(rows.map((row) => row.matchId)).toEqual(['EUW1_1'])

    // a second walk over the same listing must spend nothing on it
    const second = fakeRiot(['EUW1_1'])
    const two = await walk(second)

    expect(two.result.skipped).toBe(1)
    expect(two.result.missing).toEqual([])
    expect(detailCalls(second)).toHaveLength(0)
  })

  test('a skipped id does not end the page — it is a gap, not a cursor', async () => {
    await recordSkippedMatches(ctx.db, { ids: ['EUW1_2'], reason: 'not_found' })

    const riot = fakeRiot(['EUW1_3', 'EUW1_2', 'EUW1_1'])
    const { result } = await walk(riot)

    // unlike a known id, a skip says nothing about the ids behind it: both neighbours still land
    expect(result.skipped).toBe(1)
    expect(result.created).toBe(2)
    expect(detailCalls(riot)).toHaveLength(2)
  })
})
