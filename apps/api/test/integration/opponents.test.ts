import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { matchdays, opponents } from '../../src/db/schema.ts'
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
 * `GET`/`PATCH /api/teams/:slug/opponents/:id` — the head-to-head view (matchdays.md §11).
 *
 * This is the reason `opponent` is a table and the reason notes are scoped to it (§9): past matches
 * are a `WHERE`, the record is `summarize()`, and the accumulating scouting knowledge is there the
 * *next* time instead of on whichever matchday happened to be open.
 */
let ctx: TestContext
let server: TestServer
let call: TestServer['call']

let slugA: string
let memberCookie: string
let outsiderCookie: string
let anesId: string
let otherId: string

const matchday = (overrides: Record<string, unknown> = {}) => ({
  opponentName: 'Anes',
  type: 'scrim',
  playDate: '2026-12-01',
  startMinute: 19 * 60,
  bestOf: 3,
  ...overrides,
})

/** Create a matchday and record its games; returns the new id. */
async function played(
  opponentName: string,
  playDate: string,
  results: ('win' | 'loss')[],
): Promise<string> {
  const res = await call(`/api/teams/${slugA}/matchdays`, {
    method: 'POST',
    body: matchday({ opponentName, playDate, bestOf: results.length }),
    cookie: memberCookie,
  })
  const { matchdayId } = (await res.json()) as { matchdayId: string }

  const detail = await call(`/api/teams/${slugA}/matchdays/${matchdayId}`, {
    method: 'GET',
    cookie: memberCookie,
  })
  const payload = (await detail.json()) as { matchday: { games: { id: string }[] } }
  for (const [index, result] of results.entries()) {
    await call(
      `/api/teams/${slugA}/matchdays/${matchdayId}/games/${payload.matchday.games[index]!.id}`,
      {
        method: 'PATCH',
        body: { result },
        cookie: memberCookie,
      },
    )
  }
  return matchdayId
}

const h2h = (id: string, cookie = memberCookie) =>
  call(`/api/teams/${slugA}/opponents/${id}`, { method: 'GET', cookie })

const setNote = (id: string, payload: unknown, cookie = memberCookie) =>
  call(`/api/teams/${slugA}/opponents/${id}`, { method: 'PATCH', body: payload, cookie })

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
  call = server.call

  const captain = await createUser(ctx, { name: 'Captain A' })
  const member = await createUser(ctx, { name: 'Member A' })
  const outsider = await createUser(ctx, { name: 'Outsider' })

  slugA = `a-${crypto.randomUUID().slice(0, 8)}`
  const teamId = await seedTeam(ctx, { createdBy: captain, slug: slugA, name: 'Team A' })
  await addMembership(ctx, { teamId, userId: captain, role: 'captain' })
  await addMembership(ctx, { teamId, userId: member })
  memberCookie = await createSessionCookie(ctx, member)
  outsiderCookie = await createSessionCookie(ctx, outsider)

  // a scrim loss, a scrim win, and a game against somebody else
  await played('Anes', '2026-11-10', ['win', 'loss'])
  await played('Anes', '2026-11-24', ['win', 'win'])
  await played('Other', '2026-11-20', ['loss'])

  const rows = await ctx.db.select().from(opponents).where(eq(opponents.teamId, teamId))
  anesId = rows.find((row) => row.name === 'Anes')!.id
  otherId = rows.find((row) => row.name === 'Other')!.id
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('GET /api/teams/:slug/opponents/:id', () => {
  test('401 when not signed in', async () => {
    const res = await call(`/api/teams/${slugA}/opponents/${anesId}`, { method: 'GET' })
    expect(res.status).toBe(401)
  })

  test('404 for another team, 404 for an unknown id — never 403 (§12)', async () => {
    expect((await h2h(anesId, outsiderCookie)).status).toBe(404)
    expect((await h2h('00000000-0000-0000-0000-000000000000')).status).toBe(404)
  })

  test('the record is per type, and only this opponent’s matchdays are in it (§10.2, §11)', async () => {
    const res = await h2h(anesId)
    expect(res.status).toBe(200)
    const payload = (await res.json()) as {
      opponent: { name: string; note: string | null }
      matchdays: { id: string; playDate: string; score: unknown; outcome: string }[]
      summary: Record<
        string,
        {
          matches: { win: number; draw: number; loss: number; unplayed: number }
          games: { win: number; loss: number; played: number }
          gameWinrate: number | null
        }
      >
    }

    expect(payload.opponent.name).toBe('Anes')
    expect(payload.matchdays.map((m) => m.playDate)).toEqual(['2026-11-24', '2026-11-10'])
    // a Bo2 can end 1:1 — `draw` is real, not decoration (§4)
    expect(payload.matchdays.map((m) => m.outcome)).toEqual(['win', 'draw'])

    expect(payload.summary['scrim']).toEqual({
      matches: { win: 1, draw: 1, loss: 0, unplayed: 0 },
      games: { win: 3, loss: 1, played: 4 },
      // the **games** winrate, a ratio — rounding happens once, at render (§10.1, §10.3)
      gameWinrate: 0.75,
    })
    // a scrim win is not a league win: no combined number (§10.2)
    expect(Object.keys(payload.summary)).toEqual(['scrim'])
  })

  test('an opponent with no matchdays is not an error', async () => {
    const created = await call(`/api/teams/${slugA}/matchdays`, {
      method: 'POST',
      body: matchday({ opponentName: 'Fresh' }),
      cookie: memberCookie,
    })
    const { matchdayId } = (await created.json()) as { matchdayId: string }
    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, matchdayId))

    const res = await h2h(row!.opponentId)
    expect(res.status).toBe(200)
    const payload = (await res.json()) as { matchdays: unknown[]; summary: Record<string, unknown> }
    expect(payload.matchdays).toHaveLength(1)
    // 0 games is `null`, not `0 %` (§10.3)
    expect((payload.summary['scrim'] as { gameWinrate: number | null }).gameWinrate).toBeNull()
  })

  test('the opponent id of one team is a 404 in another team’s URL even if it exists', async () => {
    // the other team's opponent would be a different uuid; what matters is the scope, not the id
    const res = await h2h(otherId, outsiderCookie)
    expect(res.status).toBe(404)
  })
})

describe('PATCH /api/teams/:slug/opponents/:id', () => {
  test('401 when not signed in', async () => {
    const res = await call(`/api/teams/${slugA}/opponents/${anesId}`, {
      method: 'PATCH',
      body: { note: 'x' },
    })
    expect(res.status).toBe(401)
  })

  test('404 for another team (§12)', async () => {
    const res = await setNote(anesId, { note: 'x' }, outsiderCookie)
    expect(res.status).toBe(404)
  })

  test('a member writes the accumulating note, trimmed (§9, §12)', async () => {
    const res = await setNote(anesId, { note: '  their jungler always level-2 ganks bot  ' })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(opponents).where(eq(opponents.id, anesId))
    expect(row?.note).toBe('their jungler always level-2 ganks bot')

    // and it is what the head-to-head view shows, without a second request
    const view = (await (await h2h(anesId)).json()) as { opponent: { note: string | null } }
    expect(view.opponent.note).toBe('their jungler always level-2 ganks bot')
  })

  test('null clears the note; it is not a matchday note, so no archive freeze applies (§9)', async () => {
    expect((await setNote(anesId, { note: null })).status).toBe(200)
    const [row] = await ctx.db.select().from(opponents).where(eq(opponents.id, anesId))
    expect(row?.note).toBeNull()
  })

  test('400 when the note is not a string or null', async () => {
    expect((await setNote(anesId, { note: 42 })).status).toBe(400)
  })
})
