import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { riotAccounts } from '../../src/db/schema.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient } from '../../src/riot/client.ts'
import {
  addMembership,
  createSessionCookie,
  createTestApp,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
  type TestServer,
} from './helpers.ts'

/**
 * `POST /api/teams/:slug/matches/refresh` and its state (match-history.md §4.6, §9).
 *
 * The route is thin on purpose: every rule lives in `runTeamRefresh` and `manualRefreshState`, both
 * tested elsewhere. What is pinned here is only what HTTP adds — the guard, the status codes, the
 * `Retry-After` header, and the fact that a *refused* click makes no Riot request.
 */

let ctx: TestContext
let server: TestServer
let call: TestServer['call']

const START_MS = 1795780800000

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

type Fixture = { slug: string; cookie: string; outsiderCookie: string; userId: string }

/** A team with one member who has one live account, plus a signed-in stranger. */
async function seed(options: { member?: boolean } = {}): Promise<Fixture> {
  const userId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: userId })
  if (options.member ?? true) await addMembership(ctx, { teamId, userId })

  await ctx.db.insert(riotAccounts).values({
    id: crypto.randomUUID(),
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1' as Platform,
    puuid: `puuid-${userId.slice(0, 6)}`,
    createdAt: new Date(),
  })

  const team = await ctx.db.query.teams.findFirst()
  const outsider = await createUser(ctx)

  return {
    slug: team?.slug ?? '',
    cookie: await createSessionCookie(ctx, userId),
    outsiderCookie: await createSessionCookie(ctx, outsider),
    userId,
  }
}

function app(
  riot = createFakeRiotClient({
    matchIds: { body: ['EUW1_777'] },
    match: (id) => ({ body: PAYLOAD(id) }),
  }),
) {
  // a generous bucket: these tests count requests, they do not wait for the real budget
  const riotBucket = createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 })
  const built = createTestApp(ctx, { riot, riotBucket })
  return { ...built, riot }
}

const refresh = (slug: string, cookie: string) =>
  call(`/api/teams/${slug}/matches/refresh`, { method: 'POST', cookie })

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  server?.close()
  await ctx.drop()
})

describe('POST /matches/refresh — the guard', () => {
  test('an anonymous caller gets 401', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    expect((await refresh(fixture.slug, '')).status).toBe(401)
  })

  test('a signed-in non-member gets 404, not 403 — it must not confirm the team exists', async () => {
    const fixture = await seed({ member: false })
    server = createTestApp(ctx)
    call = server.call

    expect((await refresh(fixture.slug, fixture.outsiderCookie)).status).toBe(404)
  })
})

describe('POST /matches/refresh — the click', () => {
  test('runs the sync and reports what it bought', async () => {
    const fixture = await seed()
    const built = app()
    server = built
    call = built.call

    const response = await refresh(fixture.slug, fixture.cookie)

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ started: true, newMatches: 1, partial: false })
    // one list call for the one account
    expect(built.riot.calls).toHaveLength(2)
  })

  test('a second click inside the cooldown is 429 with Retry-After, and asks Riot nothing', async () => {
    const fixture = await seed()
    const built = app()
    server = built
    call = built.call

    expect((await refresh(fixture.slug, fixture.cookie)).status).toBe(200)

    const before = built.riot.calls.length
    const second = await refresh(fixture.slug, fixture.cookie)

    expect(second.status).toBe(429)
    expect(Number(second.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(await second.json()).toMatchObject({ retryAfterSeconds: expect.any(Number) })
    // the whole point: a refused click costs the shared budget nothing
    expect(built.riot.calls.length).toBe(before)
  })

  test('a click while a cycle holds the lock answers started:false instead of queueing', async () => {
    const fixture = await seed()
    const built = app()
    server = built
    call = built.call

    const { withMatchSyncLock } = await import('../../src/lib/match-sync-tick.ts')
    const response = await withMatchSyncLock(ctx.client, () =>
      refresh(fixture.slug, fixture.cookie),
    )

    expect(response?.status).toBe(200)
    expect(await response?.json()).toEqual({ started: false, reason: 'running' })
  })
})

describe('GET /matches/refresh — what the button shows on load', () => {
  test('a team that never refreshed may refresh', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    const response = await call(`/api/teams/${fixture.slug}/matches/refresh`, {
      cookie: fixture.cookie,
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ refreshable: true, lastRefreshAt: null })
  })

  test('after a click it reports the cooldown, so a reload does not reset the countdown', async () => {
    const fixture = await seed()
    const built = app()
    server = built
    call = built.call

    await refresh(fixture.slug, fixture.cookie)

    const state = (await (
      await call(`/api/teams/${fixture.slug}/matches/refresh`, { cookie: fixture.cookie })
    ).json()) as { refreshable: boolean; retryAfterSeconds?: number; lastOutcome?: string }

    expect(state.refreshable).toBe(false)
    expect(state.retryAfterSeconds).toBeGreaterThan(0)
    expect(state.lastOutcome).toBe('ok')
  })
})
