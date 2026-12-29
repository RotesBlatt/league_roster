import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Division, Platform, Tier } from '@lol/shared'
import { eq } from 'drizzle-orm'
import { rankHistory, riotAccounts } from '../../src/db/schema.ts'
import { createLogger } from '../../src/lib/log/logger.ts'
import { runMatchSyncTick } from '../../src/lib/match-sync-tick.ts'
import { createBus } from '../../src/realtime/bus.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotOptions } from '../../src/riot/client.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

let ctx: TestContext

const START_MS = 1795780800000 // 2026-11-27T12:00:00Z
const START = new Date(START_MS)

const SUMMONER = { summonerLevel: 600, profileIconId: 1234 }
const LEAGUE = [
  { queueType: 'RANKED_SOLO_5x5', tier: 'GOLD', rank: 'II', leaguePoints: 45 },
  { queueType: 'RANKED_FLEX_SR', tier: 'MASTER', rank: 'I', leaguePoints: 120 },
  { queueType: 'RANKED_PREMADE_5x5', tier: 'PLATINUM', rank: 'IV', leaguePoints: 96 },
]
const ACCOUNT_LABEL = { puuid: 'puuid-any', gameName: 'New Name', tagLine: 'EUW' }

const PAYLOAD = (matchId: string, queueId: number) => ({
  metadata: { dataVersion: '2', matchId, participants: [] },
  info: {
    gameStartTimestamp: START_MS,
    gameEndTimestamp: START_MS + 1_800_000,
    gameDuration: 1800,
    gameId: Number(matchId.split('_')[1]),
    queueId,
    mapId: 11,
    gameType: 'MATCHED_GAME',
    gameVersion: '[IP_ADDRESS]',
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

async function seedAccount(
  input: {
    fetchedAt?: Date | null
    archivedAt?: Date | null
    gameName?: string
    tagLine?: string
    snapshot?: Partial<typeof riotAccounts.$inferInsert>
  } = {},
) {
  const userId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: userId })
  await addMembership(ctx, { teamId, userId })

  const id = crypto.randomUUID()
  const puuid = `puuid-${id}`

  await ctx.db.insert(riotAccounts).values({
    id,
    userId,
    gameName: input.gameName ?? 'Old Name',
    tagLine: input.tagLine ?? 'OLD',
    platform: 'euw1' as Platform,
    puuid,
    fetchedAt: input.fetchedAt ?? null,
    archivedAt: input.archivedAt ?? null,
    createdAt: new Date(START_MS - 1000),
    ...input.snapshot,
  })

  return { id, puuid }
}

function fakeRiot(overrides: FakeRiotOptions = {}) {
  return createFakeRiotClient({
    matchIds: { body: [] },
    summoner: { body: SUMMONER },
    league: { body: LEAGUE },
    accountByPuuid: { body: ACCOUNT_LABEL },
    ...overrides,
  })
}

function tick(
  riot: ReturnType<typeof createFakeRiotClient>,
  logger?: ReturnType<typeof createLogger>,
) {
  return runMatchSyncTick({
    db: ctx.db,
    client: ctx.client,
    riot,
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    now: START,
    logger,
    bus: createBus(),
  })
}

const row = async (id: string) =>
  (await ctx.db.select().from(riotAccounts).where(eq(riotAccounts.id, id)))[0]

const historyRows = async (accountId: string) =>
  (await ctx.db.select().from(rankHistory).where(eq(rankHistory.riotAccountId, accountId))).sort(
    (a, b) => a.queue.localeCompare(b.queue),
  )

async function seedHistory(
  accountId: string,
  rows: {
    queue: 'solo' | 'flex' | 'ranked5'
    tier: Tier | null
    division: Division | null
    lp: number | null
  }[],
) {
  await ctx.db.insert(rankHistory).values(
    rows.map((entry) => ({
      id: crypto.randomUUID(),
      riotAccountId: accountId,
      queue: entry.queue,
      tier: entry.tier,
      division: entry.division,
      lp: entry.lp,
      recordedAt: new Date(START_MS - 1000),
    })),
  )
}

const LEAGUE_MATCHING_SNAPSHOT = {
  soloTier: 'GOLD',
  soloDivision: 'II',
  soloLP: 45,
  flexTier: 'MASTER',
  flexDivision: null,
  flexLP: 120,
  ranked5Tier: 'PLATINUM',
  ranked5Division: 'IV',
  ranked5LP: 96,
} as const

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('account refresh — new ranked game', () => {
  for (const queueId of [420, 440, 710]) {
    test(`a new game in queue ${queueId} refreshes the full snapshot`, async () => {
      const account = await seedAccount({
        fetchedAt: START,
        snapshot: { summonerLevel: 1, soloTier: 'BRONZE' },
      })

      const riot = fakeRiot({
        matchIds: { body: ['EUW1_1'] },
        match: (matchId) => ({ body: PAYLOAD(matchId, queueId) }),
      })
      await tick(riot)

      const updated = await row(account.id)
      expect(updated).toMatchObject({
        summonerLevel: 600,
        profileIconId: 1234,
        soloTier: 'GOLD',
        soloDivision: 'II',
        soloLP: 45,
        flexTier: 'MASTER',
        flexDivision: null,
        flexLP: 120,
        ranked5Tier: 'PLATINUM',
        ranked5Division: 'IV',
        ranked5LP: 96,
        fetchedAt: START,
      })
      // the new-game trigger stays two calls: the daily label lookup is not part of it
      expect(riot.calls.some((url) => url.includes('/riot/account/v1/'))).toBe(false)
    })
  }

  test('a new normal game spends no snapshot calls', async () => {
    const account = await seedAccount({
      fetchedAt: START,
      snapshot: { summonerLevel: 512, soloTier: 'GOLD', soloDivision: 'II', soloLP: 45 },
    })

    const riot = fakeRiot({
      matchIds: { body: ['EUW1_1'] },
      match: (matchId) => ({ body: PAYLOAD(matchId, 400) }),
    })
    await tick(riot)

    const unchanged = await row(account.id)
    expect(unchanged).toMatchObject({
      summonerLevel: 512,
      soloTier: 'GOLD',
      soloDivision: 'II',
      soloLP: 45,
      fetchedAt: START,
    })
    expect(
      riot.calls.some(
        (url) =>
          url.includes('/lol/summoner/v4/') ||
          url.includes('/lol/league/v4/') ||
          url.includes('/riot/account/v1/'),
      ),
    ).toBe(false)
  })
})

describe('account refresh — daily fallback', () => {
  test('a stale snapshot refreshes all facts and picks up a renamed Riot ID', async () => {
    const account = await seedAccount({
      fetchedAt: new Date(START_MS - 25 * 60 * 60_000),
    })

    await tick(fakeRiot())

    expect(await row(account.id)).toMatchObject({
      gameName: 'New Name',
      tagLine: 'EUW',
      summonerLevel: 600,
      profileIconId: 1234,
      soloTier: 'GOLD',
      soloLP: 45,
      flexTier: 'MASTER',
      flexLP: 120,
      ranked5Tier: 'PLATINUM',
      ranked5LP: 96,
      fetchedAt: START,
    })
  })

  test('an archived account is skipped', async () => {
    const account = await seedAccount({
      fetchedAt: new Date(START_MS - 25 * 60 * 60_000),
      archivedAt: new Date(START_MS),
    })
    const riot = fakeRiot()

    await tick(riot)

    expect(riot.calls).toHaveLength(0)
    expect(await row(account.id)).toMatchObject({
      gameName: 'Old Name',
      fetchedAt: new Date(START_MS - 25 * 60 * 60_000),
    })
  })

  test('a failed refresh leaves the whole previous snapshot untouched and retries later', async () => {
    const oldFetchedAt = new Date(START_MS - 25 * 60 * 60_000)
    const account = await seedAccount({
      fetchedAt: oldFetchedAt,
      snapshot: {
        summonerLevel: 512,
        profileIconId: 4568,
        soloTier: 'GOLD',
        soloDivision: 'II',
        soloLP: 45,
      },
    })

    const lines: string[] = []
    const logger = createLogger({
      level: 'warn',
      destination: { write: (line) => lines.push(line) },
    })
    await tick(fakeRiot({ summoner: { status: 429, retryAfter: '30' } }), logger)

    expect(lines.some((line) => line.includes('riot_account.refresh'))).toBe(true)
    expect(lines.some((line) => line.includes('rate_limited'))).toBe(true)
    expect(await row(account.id)).toMatchObject({
      gameName: 'Old Name',
      tagLine: 'OLD',
      summonerLevel: 512,
      profileIconId: 4568,
      soloTier: 'GOLD',
      soloDivision: 'II',
      soloLP: 45,
      flexTier: null,
      ranked5Tier: null,
      fetchedAt: oldFetchedAt,
    })

    await tick(fakeRiot())
    expect(await row(account.id)).toMatchObject({
      gameName: 'New Name',
      summonerLevel: 600,
      soloTier: 'GOLD',
      soloLP: 45,
      ranked5Tier: 'PLATINUM',
      fetchedAt: START,
    })
  })

  test('an empty league answer clears the ranks while still updating level and icon', async () => {
    const account = await seedAccount({
      fetchedAt: new Date(START_MS - 25 * 60 * 60_000),
      snapshot: {
        summonerLevel: 512,
        soloTier: 'GOLD',
        soloDivision: 'II',
        soloLP: 45,
        flexTier: 'SILVER',
        flexDivision: 'IV',
        flexLP: 12,
      },
    })

    await tick(fakeRiot({ league: { body: [] } }))

    expect(await row(account.id)).toMatchObject({
      summonerLevel: 600,
      profileIconId: 1234,
      soloTier: null,
      soloDivision: null,
      soloLP: null,
      flexTier: null,
      flexDivision: null,
      flexLP: null,
      ranked5Tier: null,
      ranked5Division: null,
      ranked5LP: null,
      fetchedAt: START,
    })
  })
})

describe('account refresh — rank history', () => {
  test('a first successful refresh records every ranked queue', async () => {
    const account = await seedAccount({ fetchedAt: new Date(START_MS - 25 * 60 * 60_000) })

    await tick(fakeRiot())

    expect(
      (await historyRows(account.id)).map((entry) => ({
        queue: entry.queue,
        tier: entry.tier,
        division: entry.division,
        lp: entry.lp,
        recordedAt: entry.recordedAt,
      })),
    ).toEqual([
      { queue: 'flex', tier: 'MASTER', division: null, lp: 120, recordedAt: START },
      { queue: 'ranked5', tier: 'PLATINUM', division: 'IV', lp: 96, recordedAt: START },
      { queue: 'solo', tier: 'GOLD', division: 'II', lp: 45, recordedAt: START },
    ])
  })

  test('a changed queue writes one row and unchanged queues write none', async () => {
    const account = await seedAccount({
      fetchedAt: new Date(START_MS - 25 * 60 * 60_000),
      snapshot: LEAGUE_MATCHING_SNAPSHOT,
    })
    await seedHistory(account.id, [
      { queue: 'solo', tier: 'GOLD', division: 'II', lp: 45 },
      { queue: 'flex', tier: 'MASTER', division: null, lp: 120 },
      { queue: 'ranked5', tier: 'PLATINUM', division: 'IV', lp: 96 },
    ])

    await tick(
      fakeRiot({
        league: {
          body: [
            { queueType: 'RANKED_SOLO_5x5', tier: 'GOLD', rank: 'II', leaguePoints: 60 },
            { queueType: 'RANKED_FLEX_SR', tier: 'MASTER', rank: 'I', leaguePoints: 120 },
            { queueType: 'RANKED_PREMADE_5x5', tier: 'PLATINUM', rank: 'IV', leaguePoints: 96 },
          ],
        },
      }),
    )

    expect(
      (await historyRows(account.id)).map((entry) => [entry.queue, entry.lp, entry.recordedAt]),
    ).toEqual([
      ['flex', 120, new Date(START_MS - 1000)],
      ['ranked5', 96, new Date(START_MS - 1000)],
      ['solo', 45, new Date(START_MS - 1000)],
      ['solo', 60, START],
    ])
  })

  test('a refresh with no changed rank writes nothing', async () => {
    const account = await seedAccount({
      fetchedAt: new Date(START_MS - 25 * 60 * 60_000),
      snapshot: LEAGUE_MATCHING_SNAPSHOT,
    })
    await seedHistory(account.id, [
      { queue: 'solo', tier: 'GOLD', division: 'II', lp: 45 },
      { queue: 'flex', tier: 'MASTER', division: null, lp: 120 },
      { queue: 'ranked5', tier: 'PLATINUM', division: 'IV', lp: 96 },
    ])

    await tick(fakeRiot())

    expect(await historyRows(account.id)).toHaveLength(3)
  })

  test('a failed refresh writes no history', async () => {
    const account = await seedAccount({ fetchedAt: new Date(START_MS - 25 * 60 * 60_000) })

    await tick(fakeRiot({ summoner: { status: 429, retryAfter: '30' } }))

    expect(await historyRows(account.id)).toEqual([])
  })

  test('ranked to unranked writes a row with null rank fields', async () => {
    const account = await seedAccount({
      fetchedAt: new Date(START_MS - 25 * 60 * 60_000),
      snapshot: { soloTier: 'GOLD', soloDivision: 'II', soloLP: 45 },
    })
    await seedHistory(account.id, [{ queue: 'solo', tier: 'GOLD', division: 'II', lp: 45 }])

    await tick(fakeRiot({ league: { body: [] } }))

    expect(
      (await historyRows(account.id)).map((entry) => [
        entry.queue,
        entry.tier,
        entry.division,
        entry.lp,
      ]),
    ).toEqual([
      ['solo', 'GOLD', 'II', 45],
      ['solo', null, null, null],
    ])
  })

  test('unranked to ranked writes a normal row', async () => {
    const account = await seedAccount({ fetchedAt: new Date(START_MS - 25 * 60 * 60_000) })
    await seedHistory(account.id, [{ queue: 'solo', tier: null, division: null, lp: null }])

    await tick(
      fakeRiot({
        league: {
          body: [{ queueType: 'RANKED_SOLO_5x5', tier: 'GOLD', rank: 'II', leaguePoints: 45 }],
        },
      }),
    )

    expect(
      (await historyRows(account.id)).map((entry) => [
        entry.queue,
        entry.tier,
        entry.division,
        entry.lp,
      ]),
    ).toEqual([
      ['solo', null, null, null],
      ['solo', 'GOLD', 'II', 45],
    ])
  })
})
