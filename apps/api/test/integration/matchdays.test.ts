import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { matchdays, matchGames, opponents } from '../../src/db/schema.ts'
import { upsertOpponent } from '../../src/lib/matchday-write.ts'
import { uniqueViolation } from '../../src/lib/pg-errors.ts'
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

/** The opponent a POST actually attached — read back, because the response only carries an id. */
async function opponentIdOf(res: Response): Promise<string | undefined> {
  const { matchdayId } = (await res.json()) as { matchdayId: string }
  const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, matchdayId))
  return row?.opponentId
}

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
    const firstId = await opponentIdOf(await post(body({ opponentName: 'Anes' })))
    const secondId = await opponentIdOf(await post(body({ opponentName: 'anes ' })))

    expect(secondId).toBe(firstId)
    const rows = await ctx.db.select().from(opponents).where(eq(opponents.id, firstId!))
    expect(rows.length).toBe(1)
  })

  test('two members creating "Anes" and "anes " at once keep one opponent — the right one (§3)', async () => {
    // An unrelated opponent first, so a recovery that reads "some row of this team" picks the wrong
    // one and this fails loudly. Ageing it makes that order deterministic, not incidental.
    const seeded = await post(body({ opponentName: 'Zzz' }))
    const seededId = await opponentIdOf(seeded)

    const [a, b] = await Promise.all([
      post(body({ opponentName: 'Anes' })),
      post(body({ opponentName: 'anes ' })),
    ])
    const [idA, idB] = [await opponentIdOf(a), await opponentIdOf(b)]

    // one opponent, not two: neither call may fork the name
    expect(idB).toBe(idA)
    // and it is the one they asked for, not the team's oldest row
    expect(idA).not.toBe(seededId)
    const [row] = await ctx.db.select().from(opponents).where(eq(opponents.id, idA!))
    expect(row?.name.trim().toLowerCase()).toBe('anes')
  })

  test('the database itself refuses a name that only differs by whitespace (§3)', async () => {
    await ctx.db
      .insert(opponents)
      .values({ id: crypto.randomUUID(), teamId: teamAId, name: 'Fold', createdAt: new Date() })

    const attempt = ctx.db
      .insert(opponents)
      .values({ id: crypto.randomUUID(), teamId: teamAId, name: '  FOLD  ', createdAt: new Date() })
    const refused = await Promise.resolve(attempt).then(
      () => null,
      (error: unknown) => error,
    )

    // the *folded* index is what refuses it — case and surrounding whitespace, not case alone
    expect(uniqueViolation(refused)).toBe('opponent_teamId_name_lower_idx')
  })

  test('re-asking for a name that exists returns that row — not the team’s oldest (§3)', async () => {
    // The branch a lost insert lands in, made deterministic: `upsertOpponent` is called directly.
    // "Zzz" is seeded first, so a recovery that reads "some row of this team" answers Zzz here.
    const zzz = await upsertOpponent(ctx.db, teamAId, 'Zzz', new Date())
    const anes = await upsertOpponent(ctx.db, teamAId, 'Anes', new Date())
    const again = await upsertOpponent(ctx.db, teamAId, '  ANES  ', new Date())

    expect(again.id).toBe(anes.id)
    expect(again.id).not.toBe(zzz.id)

    const folded = await ctx.db.select().from(opponents).where(eq(opponents.teamId, teamAId))
    expect(folded.filter((row) => row.name.trim().toLowerCase() === 'anes')).toHaveLength(1)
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

/**
 * The one read the matchday page needs (§14): the matchday, its games in `idx` order and its enemy
 * players. Score and outcome are **derived** here as in the list (§4) — never stored.
 */
describe('GET /api/teams/:slug/matchdays/:matchId', () => {
  const detail = (id: string, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays/${id}`, { method: 'GET', cookie })

  async function created(payload: Record<string, unknown> = {}): Promise<string> {
    const res = await post(body(payload))
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    return matchdayId
  }

  test('401 when not signed in', async () => {
    const id = await created()
    const res = await call(`/api/teams/${slugA}/matchdays/${id}`, { method: 'GET' })
    expect(res.status).toBe(401)
  })

  test('404 for a team you are not a member of — never 403 (§12)', async () => {
    const id = await created()
    const res = await detail(id, outsiderCookie)
    expect(res.status).toBe(404)
  })

  test('404 for an unknown id', async () => {
    const res = await detail('00000000-0000-0000-0000-000000000000')
    expect(res.status).toBe(404)
  })

  test('the matchday comes back with its games in idx order and its enemy players', async () => {
    const id = await created({ bestOf: 5, opponentName: 'Detail' })
    const res = await detail(id)
    expect(res.status).toBe(200)

    const payload = (await res.json()) as {
      matchday: {
        id: string
        opponentName: string
        type: string
        bestOf: number
        games: { idx: number; result: string | null }[]
        enemyPlayers: unknown[]
        score: { wins: number; losses: number; played: number }
        outcome: string
      }
    }

    expect(payload.matchday.id).toBe(id)
    expect(payload.matchday.opponentName).toBe('Detail')
    expect(payload.matchday.games.map((g) => g.idx)).toEqual([1, 2, 3, 4, 5])
    expect(payload.matchday.enemyPlayers).toEqual([])
    // scheduled, nothing recorded: incomplete is not a bug state (§4)
    expect(payload.matchday.score).toEqual({ wins: 0, losses: 0, played: 0 })
    expect(payload.matchday.outcome).toBe('incomplete')
  })

  test('the derived score follows the recorded games (§4)', async () => {
    const id = await created({ bestOf: 3, opponentName: 'Scored' })
    const games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))
    await ctx.db.update(matchGames).set({ result: 'win' }).where(eq(matchGames.id, games[0]!.id))
    await ctx.db.update(matchGames).set({ result: 'loss' }).where(eq(matchGames.id, games[1]!.id))

    const res = await detail(id)
    expect(res.status).toBe(200)
    const payload = (await res.json()) as {
      matchday: { score: { wins: number; losses: number; played: number }; outcome: string }
    }
    expect(payload.matchday.score).toEqual({ wins: 1, losses: 1, played: 2 })
    // 1:1 in a Bo3 is not complete — the third game decides it
    expect(payload.matchday.outcome).toBe('incomplete')
  })
})
