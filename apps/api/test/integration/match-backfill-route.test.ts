import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { matchBackfillAccounts, riotAccounts } from '../../src/db/schema.ts'
import { loadBackfill } from '../../src/lib/match-backfill-store.ts'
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
 * `POST` / `GET /api/teams/:slug/matches/backfill` (match-history.md §4.5).
 *
 * Thin on purpose, exactly like `/refresh`: every rule lives in `startBackfill` and
 * `loadBackfill`, both tested in `match-backfill.test.ts`. What HTTP adds, and what is pinned
 * here, is the guard — **captain only**, because this is the one action that spends the team's
 * shared Riot budget on a request rather than on a schedule — and the status codes.
 */

let ctx: TestContext
let server: TestServer
let call: TestServer['call']

type Fixture = { slug: string; captainCookie: string; memberCookie: string }

/** A team with a captain (one live account) and a plain member (one live account). */
async function seed(): Promise<Fixture> {
  const captainId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: captainId })
  await addMembership(ctx, { teamId, userId: captainId, role: 'captain' })

  const memberId = await createUser(ctx)
  await addMembership(ctx, { teamId, userId: memberId })

  for (const userId of [captainId, memberId]) {
    await ctx.db.insert(riotAccounts).values({
      id: crypto.randomUUID(),
      userId,
      gameName: 'Test',
      tagLine: 'EUW',
      platform: 'euw1' as Platform,
      puuid: crypto.randomUUID(),
      archivedAt: null,
      createdAt: new Date(),
    })
  }

  const team = await ctx.db.query.teams.findFirst()

  return {
    slug: team?.slug ?? '',
    captainCookie: await createSessionCookie(ctx, captainId),
    memberCookie: await createSessionCookie(ctx, memberId),
  }
}

/** `call` hands back a real `Response`; these two unwrap it the same way a client would. */
async function startBackfillRoute(slug: string, cookie: string, body: unknown) {
  const response = await call(`/api/teams/${slug}/matches/backfill`, {
    method: 'POST',
    cookie,
    body,
  })

  return { status: response.status, body: await response.json().catch(() => null) }
}

/** Riot's own shape, just enough for the parser to accept it. */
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

/**
 * The kick is fire-and-forget, so its effect is polled for. Bounded on purpose: a walk of two
 * accounts against a fake client is milliseconds, and a test that waits forever hides the bug it
 * was meant to catch behind a timeout.
 */
async function waitFor(predicate: () => Promise<boolean>, budgetMs = 2_000): Promise<boolean> {
  const until = Date.now() + budgetMs
  while (Date.now() < until) {
    if (await predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return predicate()
}

async function readBackfill(slug: string, cookie: string) {
  const response = await call(`/api/teams/${slug}/matches/backfill`, { cookie })

  return { status: response.status, body: await response.json().catch(() => null) }
}

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  server?.close()
  await ctx.drop()
})

describe('POST /matches/backfill — the guard', () => {
  test('an anonymous caller gets 401', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    expect((await startBackfillRoute(fixture.slug, '', { games: 20 })).status).toBe(401)
  })

  test('a plain member gets 403 — this is not the refresh button', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    expect(
      (await startBackfillRoute(fixture.slug, fixture.memberCookie, { games: 20 })).status,
    ).toBe(403)
  })

  test('a member of another team gets 404 — the team is not confirmed to exist', async () => {
    const fixture = await seed()
    const stranger = await createUser(ctx)
    await seedTeam(ctx, { createdBy: stranger })
    const strangerCookie = await createSessionCookie(ctx, stranger)
    server = createTestApp(ctx)
    call = server.call

    // 403 is for a member whose role is too small; a non-member is not told the team exists
    // (`plugins/auth.ts`: "404, never 403, so the response cannot confirm that another team exists")
    expect((await startBackfillRoute(fixture.slug, strangerCookie, { games: 20 })).status).toBe(404)
  })
})

describe('POST /matches/backfill — the happy path', () => {
  test('a captain queues the team, and the answer says how many accounts', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    const response = await startBackfillRoute(fixture.slug, fixture.captainCookie, { games: 50 })

    expect(response.status).toBe(202)
    expect(response.body).toEqual({ queued: true, games: 50, accounts: 2 })
  })

  test('an amount outside the presets is 400, and queues nothing', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    const response = await startBackfillRoute(fixture.slug, fixture.captainCookie, { games: 21 })

    expect(response.status).toBe(400)
    const team = await ctx.db.query.teams.findFirst()
    expect(await loadBackfill(ctx.db, team?.id ?? '')).toBeNull()
  })

  test('a missing amount is 400, not a silent default', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    expect((await startBackfillRoute(fixture.slug, fixture.captainCookie, {})).status).toBe(400)
  })

  test('a team with no accounts is 409, and says why', async () => {
    const captainId = await createUser(ctx)
    const teamId = await seedTeam(ctx, { createdBy: captainId })
    await addMembership(ctx, { teamId, userId: captainId, role: 'captain' })
    const team = await ctx.db.query.teams.findFirst()
    server = createTestApp(ctx)
    call = server.call

    const response = await startBackfillRoute(
      team?.slug ?? '',
      await createSessionCookie(ctx, captainId),
      { games: 20 },
    )

    expect(response.status).toBe(409)
    expect(response.body).toEqual({ reason: 'no_accounts' })
  })

  test('a second start while it runs is 409 running, not a second walk', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    await startBackfillRoute(fixture.slug, fixture.captainCookie, { games: 20 })
    const second = await startBackfillRoute(fixture.slug, fixture.captainCookie, { games: 100 })

    expect(second.status).toBe(409)
    expect(second.body).toEqual({ reason: 'running' })
  })
})

describe('POST /matches/backfill — the kick', () => {
  test('a queued run starts walking at once, not on the next timer tick', async () => {
    const fixture = await seed()
    const riot = createFakeRiotClient({
      matchIds: { body: ['EUW1_777'] },
      match: (id) => ({ body: PAYLOAD(id) }),
    })
    server = createTestApp(ctx, { riot })
    call = server.call

    const response = await startBackfillRoute(fixture.slug, fixture.captainCookie, { games: 20 })
    expect(response.status).toBe(202)

    const team = await ctx.db.query.teams.findFirst()
    const walked = await waitFor(
      async () => (await loadBackfill(ctx.db, team?.id ?? ''))?.progress.status === 'done',
    )

    // the minute timer would have taken up to 60 s; this proves the click itself started the walk
    expect(walked).toBe(true)
    expect(riot.calls.filter((url) => url.includes('/by-puuid/')).length).toBe(2)
    expect(riot.calls.filter((url) => /\/matches\/EUW1_/.test(url)).length).toBe(1)
  })

  test('an off-preset request walks nothing at all', async () => {
    const fixture = await seed()
    const riot = createFakeRiotClient({ matchIds: { body: ['EUW1_777'] } })
    server = createTestApp(ctx, { riot })
    call = server.call

    await startBackfillRoute(fixture.slug, fixture.captainCookie, { games: 21 })
    // nothing was queued, so nothing may be walked — a refused request spends no budget
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(riot.calls).toHaveLength(0)
  })
})

describe('GET /matches/backfill', () => {
  test('a member may read the progress — seeing that it is running is the point', async () => {
    const fixture = await seed()
    // the POST kicks a walk in the background; a fake client keeps that walk from racing the
    // doneAt rows this test seeds, and a real client would contact Riot
    server = createTestApp(ctx, { riot: createFakeRiotClient() })
    call = server.call

    await startBackfillRoute(fixture.slug, fixture.captainCookie, { games: 20 })
    const team = await ctx.db.query.teams.findFirst()
    await ctx.db.update(matchBackfillAccounts).set({ doneAt: new Date() })

    const response = await readBackfill(fixture.slug, fixture.memberCookie)

    expect(response.status).toBe(200)
    // wrapped on purpose: an absent request and a running one are the same shape to a reader
    expect(response.body).toMatchObject({
      backfill: {
        games: 20,
        progress: { status: 'done', accounts: 2, finished: 2, accountsRemaining: 0 },
      },
    })
    expect(team).not.toBeNull()
  })

  test('a team that never asked gets null rather than a fabricated request', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    const response = await readBackfill(fixture.slug, fixture.memberCookie)

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ backfill: null })
  })

  test('an anonymous caller gets 401', async () => {
    const fixture = await seed()
    server = createTestApp(ctx)
    call = server.call

    expect((await readBackfill(fixture.slug, '')).status).toBe(401)
  })
})
