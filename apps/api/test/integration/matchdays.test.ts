import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { matchdays, matchGames, opponents } from '../../src/db/schema.ts'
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
 * `GET`/`POST /api/teams/:slug/matchdays` — the fixture half of matchdays.md (§3, §12, §14).
 *
 * What is pinned here is the shape of the manual path: any member creates (§12), the opponent is
 * upserted by name so "Anes" and "anes " are one team (§3), and the game rows exist as soon as the
 * matchday does (§4 — that is what renders the Games table). The path is `matchdays`, not
 * `matches`: `/api/teams/:slug/matches` belongs to match-history.
 */
let ctx: TestContext
let server: TestServer
let call: TestServer['call']

let teamAId: string
let slugA: string
let memberA: string
let memberCookie: string
let outsiderCookie: string

function body(overrides: Record<string, unknown> = {}) {
  return {
    opponentName: 'Anes',
    type: 'scrim',
    playDate: '2026-12-01',
    startMinute: 19 * 60,
    bestOf: 3,
    ...overrides,
  }
}

const post = (payload: unknown, cookie = memberCookie) =>
  call(`/api/teams/${slugA}/matchdays`, { method: 'POST', body: payload, cookie })

const list = (cookie = memberCookie) =>
  call(`/api/teams/${slugA}/matchdays`, { method: 'GET', cookie })

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
  call = server.call

  const captain = await createUser(ctx, { name: 'Captain A' })
  memberA = await createUser(ctx, { name: 'Member A' })
  const outsider = await createUser(ctx, { name: 'Outsider' })

  slugA = `a-${crypto.randomUUID().slice(0, 8)}`
  teamAId = await seedTeam(ctx, { createdBy: captain, slug: slugA, name: 'Team A' })
  await addMembership(ctx, { teamId: teamAId, userId: captain, role: 'captain' })
  await addMembership(ctx, { teamId: teamAId, userId: memberA })

  memberCookie = await createSessionCookie(ctx, memberA)
  outsiderCookie = await createSessionCookie(ctx, outsider)
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('GET /api/teams/:slug/matchdays', () => {
  test('401 when not signed in', async () => {
    const res = await call(`/api/teams/${slugA}/matchdays`, { method: 'GET' })
    expect(res.status).toBe(401)
  })

  test('404 for a team you are not a member of — never 403 (§12)', async () => {
    const res = await call(`/api/teams/${slugA}/matchdays`, {
      method: 'GET',
      cookie: outsiderCookie,
    })
    expect(res.status).toBe(404)
  })

  test('an empty list is an empty list, not an error', async () => {
    const res = await list()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ matchdays: [] })
  })
})

describe('POST /api/teams/:slug/matchdays', () => {
  test('a plain member creates a matchday (§12) — 201 with games 1..bestOf', async () => {
    const res = await post(body())
    expect(res.status).toBe(201)
    const { matchdayId } = (await res.json()) as { matchdayId: string }

    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, matchdayId))
    expect(row?.createdBy).toBe(memberA)

    // the game rows exist as soon as the matchday does (§4)
    const games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, matchdayId))
    expect(games.length).toBe(3)
    expect(games.map((g) => g.idx)).toEqual([1, 2, 3])
    expect(games.every((g) => g.result === null)).toBe(true)
  })

  test('the opponent is upserted by name, case-insensitively (§3)', async () => {
    const opponentIdOf = async (res: Response) => {
      const { matchdayId } = (await res.json()) as { matchdayId: string }
      const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, matchdayId))
      return row?.opponentId
    }

    const firstId = await opponentIdOf(await post(body({ opponentName: 'Anes' })))
    const secondId = await opponentIdOf(await post(body({ opponentName: 'anes ' })))

    expect(secondId).toBe(firstId)
    const rows = await ctx.db.select().from(opponents).where(eq(opponents.id, firstId!))
    expect(rows.length).toBe(1)
  })

  test('400 when type is "other" without a typeLabel (§3)', async () => {
    const res = await post(body({ type: 'other' }))
    expect(res.status).toBe(400)
  })

  test('422 when bestOf is not a series length (t validation)', async () => {
    const res = await post(body({ bestOf: 6 }))
    expect(res.status).toBe(422)
  })

  test('422 when startMinute is out of the wall-clock range (§7)', async () => {
    const res = await post(body({ startMinute: 1500 }))
    expect(res.status).toBe(422)
  })

  test('422 when playDate is not a date', async () => {
    const res = await post(body({ playDate: 'next tuesday' }))
    expect(res.status).toBe(422)
  })

  test('422 when the body is missing a required field', async () => {
    const res = await post({ type: 'scrim' })
    expect(res.status).toBe(422)
  })

  test('401 when not signed in', async () => {
    const res = await call(`/api/teams/${slugA}/matchdays`, { method: 'POST', body: body() })
    expect(res.status).toBe(401)
  })

  test('the created matchday shows up in the list with its derived score', async () => {
    const res = await list()
    expect(res.status).toBe(200)
    const { matchdays: rows } = (await res.json()) as {
      matchdays: { id: string; score: { wins: number; losses: number; played: number } }[]
    }
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0]!.score).toEqual({ wins: 0, losses: 0, played: 0 })
  })

  test('the matchday row carries the team from the session, never from the body (§12)', async () => {
    const res = await post(body({ teamId: 'some-other-team' }))
    expect(res.status).toBe(201)
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    const rows = await ctx.db.select().from(matchdays).where(eq(matchdays.id, matchdayId))
    expect(rows[0]!.teamId).toBe(teamAId)
  })
})
