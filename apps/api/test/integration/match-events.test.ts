import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { riotAccounts, tournamentCodes, tournamentGames, tournaments } from '../../src/db/schema.ts'
import { loadBackfill } from '../../src/lib/match-backfill-store.ts'
import type { TeamEvent } from '../../src/realtime/bus.ts'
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
 * Match-history route writes publish `match:games` (realtime.md §12): manual entry, notes, refresh,
 * starting a backfill, and unlinking games when a tournament code is removed. Refused writes and
 * writes that change no games publish nothing.
 */
let ctx: TestContext
let server: TestServer | null = null

const watch = (s: TestServer, teamId: string): TeamEvent[] => {
  const seen: TeamEvent[] = []
  s.bus.subscribe({ teamId }, (event) => seen.push(event))
  return seen
}

type Fixture = {
  teamId: string
  slug: string
  memberId: string
  cookie: string
  captainCookie: string
}

async function seed(options: { accounts?: number } = {}): Promise<Fixture> {
  const captain = await createUser(ctx, { name: 'Captain' })
  const member = await createUser(ctx, { name: 'Member' })
  const slug = `t-${crypto.randomUUID().slice(0, 8)}`
  const teamId = await seedTeam(ctx, { createdBy: captain, slug, name: 'Team' })
  await addMembership(ctx, { teamId, userId: captain, role: 'captain' })
  await addMembership(ctx, { teamId, userId: member })

  for (let i = 0; i < (options.accounts ?? 0); i += 1) {
    await ctx.db.insert(riotAccounts).values({
      id: crypto.randomUUID(),
      userId: captain,
      gameName: 'Test',
      tagLine: 'EUW',
      platform: 'euw1' as Platform,
      puuid: `puuid-${i + 1}`,
      createdAt: new Date(),
    })
  }

  return {
    teamId,
    slug,
    memberId: member,
    cookie: await createSessionCookie(ctx, member),
    captainCookie: await createSessionCookie(ctx, captain),
  }
}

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
    gameVersion: '15.1.1',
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

beforeEach(async () => {
  ctx = await createTestContext()
  server = null
})

afterEach(async () => {
  server?.close()
  await ctx.drop()
})

describe('POST /matches (manual entry)', () => {
  test('a manual game publishes; an invalid body publishes nothing', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const body = {
      playedAt: '2026-11-20T21:30:00.000Z',
      kind: 'scrim',
      win: true,
      players: [{ userId: fx.memberId, championId: 103 }],
    }
    const ok = await built.call(`/api/teams/${fx.slug}/matches`, {
      method: 'POST',
      cookie: fx.cookie,
      body,
    })
    expect(ok.status).toBe(201)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'match:games' }])

    seen.length = 0
    const invalid = await built.call(`/api/teams/${fx.slug}/matches`, {
      method: 'POST',
      cookie: fx.cookie,
      body: { ...body, playedAt: 'not-a-date' },
    })
    expect(invalid.status).toBeGreaterThanOrEqual(400)
    expect(seen).toEqual([])
  })
})

describe('PATCH /matches/:matchId/annotation', () => {
  test('a note publishes; a foreign/missing match publishes nothing', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const created = await built.call(`/api/teams/${fx.slug}/matches`, {
      method: 'POST',
      cookie: fx.cookie,
      body: {
        playedAt: '2026-11-20T21:30:00.000Z',
        kind: 'scrim',
        win: true,
        players: [{ userId: fx.memberId, championId: 103 }],
      },
    })
    const { matchId } = (await created.json()) as { matchId: string }
    seen.length = 0

    const note = await built.call(`/api/teams/${fx.slug}/matches/${matchId}/annotation`, {
      method: 'PATCH',
      cookie: fx.cookie,
      body: { note: 'bot lane inted' },
    })
    expect(note.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'match:games' }])

    seen.length = 0
    const missing = await built.call(`/api/teams/${fx.slug}/matches/nope/annotation`, {
      method: 'PATCH',
      cookie: fx.cookie,
      body: { note: 'x' },
    })
    expect(missing.status).toBe(404)
    expect(seen).toEqual([])
  })
})

describe('POST /matches/refresh', () => {
  test('new games publish; a refused click in cooldown publishes nothing', async () => {
    const fx = await seed({ accounts: 1 })
    const riot = createFakeRiotClient({
      matchIds: { body: ['EUW1_777'] },
      match: (id) => ({ body: PAYLOAD(id) }),
    })
    const built = createTestApp(ctx, {
      riot,
      riotBucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    })
    server = built
    const seen = watch(built, fx.teamId)

    const first = await built.call(`/api/teams/${fx.slug}/matches/refresh`, {
      method: 'POST',
      cookie: fx.cookie,
    })
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({ started: true, newMatches: 1 })
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'match:games' }])

    seen.length = 0
    const second = await built.call(`/api/teams/${fx.slug}/matches/refresh`, {
      method: 'POST',
      cookie: fx.cookie,
    })
    expect(second.status).toBe(429)
    expect(seen).toEqual([])
  })
})

describe('POST /matches/backfill', () => {
  test('a captain start publishes; a member refusal publishes nothing', async () => {
    const fx = await seed({ accounts: 1 })
    const riot = createFakeRiotClient({ matchIds: { body: [] } })
    const built = createTestApp(ctx, {
      riot,
      riotBucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    })
    server = built
    const seen = watch(built, fx.teamId)

    const refused = await built.call(`/api/teams/${fx.slug}/matches/backfill`, {
      method: 'POST',
      cookie: fx.cookie,
      body: { games: 20 },
    })
    expect(refused.status).toBe(403)
    expect(seen).toEqual([])

    const started = await built.call(`/api/teams/${fx.slug}/matches/backfill`, {
      method: 'POST',
      cookie: fx.captainCookie,
      body: { games: 20 },
    })
    expect(started.status).toBe(202)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'match:games' }])

    // let the fire-and-forget walk finish before the throwaway database is dropped
    const deadline = Date.now() + 2_000
    while (Date.now() < deadline) {
      const state = await loadBackfill(ctx.db, fx.teamId)
      if (state?.progress.status !== 'running') break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  })
})

describe('DELETE /tournaments/codes/:code', () => {
  test('removing a code that unlinked games publishes; one with nothing linked does not', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const created = await built.call(`/api/teams/${fx.slug}/matches`, {
      method: 'POST',
      cookie: fx.cookie,
      body: {
        playedAt: '2026-11-20T21:30:00.000Z',
        kind: 'scrim',
        win: true,
        players: [{ userId: fx.memberId, championId: 103 }],
      },
    })
    const { matchId } = (await created.json()) as { matchId: string }
    seen.length = 0

    const tournamentId = crypto.randomUUID()
    const code = 'CODE-WITH-GAME'
    await ctx.db.insert(tournaments).values({
      id: tournamentId,
      teamId: fx.teamId,
      name: 'Cup',
      platformId: 'euw1',
      kind: 'tournament',
      createdAt: new Date(),
    })
    await ctx.db.insert(tournamentCodes).values({ code, tournamentId, platformId: 'euw1' })
    await ctx.db.insert(tournamentGames).values({ tournamentId, matchId, tournamentCode: code })

    const removed = await built.call(`/api/teams/${fx.slug}/tournaments/codes/${code}`, {
      method: 'DELETE',
      cookie: fx.cookie,
    })
    expect(removed.status).toBe(200)
    expect(await removed.json()).toMatchObject({ unlinkedGames: 1 })
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'match:games' }])

    // a code with no linked games changes nothing in the games data
    seen.length = 0
    const emptyId = crypto.randomUUID()
    const emptyCode = 'CODE-EMPTY'
    await ctx.db.insert(tournaments).values({
      id: emptyId,
      teamId: fx.teamId,
      name: 'Empty Cup',
      platformId: 'euw1',
      kind: 'tournament',
      createdAt: new Date(),
    })
    await ctx.db.insert(tournamentCodes).values({
      code: emptyCode,
      tournamentId: emptyId,
      platformId: 'euw1',
    })
    const emptyRemoved = await built.call(`/api/teams/${fx.slug}/tournaments/codes/${emptyCode}`, {
      method: 'DELETE',
      cookie: fx.cookie,
    })
    expect(emptyRemoved.status).toBe(200)
    expect(await emptyRemoved.json()).toMatchObject({ unlinkedGames: 0 })
    expect(seen).toEqual([])
  })
})
