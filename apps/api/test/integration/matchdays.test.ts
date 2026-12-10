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
let captainCookie: string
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
  captainCookie = await createSessionCookie(ctx, captain)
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

/**
 * Recording a game (§2.1, §4, §12): the result, the side, the VOD and its note. This is the
 * *only* path that has to work — most scrims and league games are not visible to Riot at all, so
 * `riotMatchId` stays NULL here from first to last.
 */
describe('PATCH /api/teams/:slug/matchdays/:matchId/games/:gameId', () => {
  async function seedGame(bestOf = 3): Promise<{ matchdayId: string; gameId: string }> {
    const res = await post(body({ bestOf, opponentName: `Record-${crypto.randomUUID()}` }))
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    const [game] = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, matchdayId))
    return { matchdayId, gameId: game!.id }
  }

  const record = (matchdayId: string, gameId: string, payload: unknown, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays/${matchdayId}/games/${gameId}`, {
      method: 'PATCH',
      body: payload,
      cookie,
    })

  test('401 when not signed in', async () => {
    const { matchdayId, gameId } = await seedGame()
    const res = await call(`/api/teams/${slugA}/matchdays/${matchdayId}/games/${gameId}`, {
      method: 'PATCH',
      body: { result: 'win' },
    })
    expect(res.status).toBe(401)
  })

  test('404 for a team you are not a member of — never 403 (§12)', async () => {
    const { matchdayId, gameId } = await seedGame()
    const res = await record(matchdayId, gameId, { result: 'win' }, outsiderCookie)
    expect(res.status).toBe(404)
  })

  test('404 for a game of a different matchday in another team', async () => {
    const { matchdayId } = await seedGame()
    const res = await record(matchdayId, '00000000-0000-0000-0000-000000000000', {
      result: 'win',
    })
    expect(res.status).toBe(404)
  })

  test('a plain member records result, side, VOD and note (§12)', async () => {
    const { matchdayId, gameId } = await seedGame()
    const res = await record(matchdayId, gameId, {
      result: 'win',
      side: 'blue',
      vodUrl: 'https://www.youtube.com/watch?v=abc',
      vodNote: '19:42 first blood',
    })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(matchGames).where(eq(matchGames.id, gameId))
    expect(row?.result).toBe('win')
    expect(row?.side).toBe('blue')
    expect(row?.vodUrl).toBe('https://www.youtube.com/watch?v=abc')
    expect(row?.vodNote).toBe('19:42 first blood')
    // manual is the normal case and stays the default forever (§2.1)
    expect(row?.resultSource).toBe('manual')
    expect(row?.riotMatchId).toBeNull()
    // typed-in results have an owner (§2.1): a wrong score has a person to ask
    expect(row?.recordedBy).toBe(memberA)
    expect(row?.recordedAt).not.toBeNull()
  })

  test('a later partial PATCH keeps the fields it did not mention', async () => {
    const { matchdayId, gameId } = await seedGame()
    await record(matchdayId, gameId, { result: 'win', side: 'blue' })
    const res = await record(matchdayId, gameId, { vodNote: 'late note' })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(matchGames).where(eq(matchGames.id, gameId))
    expect(row?.result).toBe('win')
    expect(row?.side).toBe('blue')
    expect(row?.vodNote).toBe('late note')
  })

  test('null clears a field, an omitted field leaves it alone', async () => {
    const { matchdayId, gameId } = await seedGame()
    await record(matchdayId, gameId, { result: 'loss', side: 'red' })
    const res = await record(matchdayId, gameId, { side: null })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(matchGames).where(eq(matchGames.id, gameId))
    expect(row?.result).toBe('loss')
    expect(row?.side).toBeNull()
  })

  test('the matchday updatedAt moves with the game (§12 "last edited")', async () => {
    const { matchdayId, gameId } = await seedGame()
    const [before] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, matchdayId))
    await new Promise((resolve) => setTimeout(resolve, 10))
    await record(matchdayId, gameId, { result: 'win' })
    const [after] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, matchdayId))
    expect(after!.updatedAt.getTime()).toBeGreaterThan(before!.updatedAt.getTime())
  })

  test('400 when result is not win/loss (§16 has no "U" for a game)', async () => {
    const { matchdayId, gameId } = await seedGame()
    const res = await record(matchdayId, gameId, { result: 'draw' })
    expect(res.status).toBe(400)
  })

  test("400 when side is not blue/red — Riot's 100/200 belong in a mapper (§16)", async () => {
    const { matchdayId, gameId } = await seedGame()
    const res = await record(matchdayId, gameId, { side: '100' })
    expect(res.status).toBe(400)
  })

  test('the matchday read shows the recorded series as won (§4 end to end)', async () => {
    const { matchdayId } = await seedGame(3)
    const games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, matchdayId))
    await record(matchdayId, games[0]!.id, { result: 'win', side: 'blue' })
    await record(matchdayId, games[1]!.id, { result: 'win', side: 'red' })
    await record(matchdayId, games[2]!.id, { result: 'loss', side: 'blue' })

    const res = await call(`/api/teams/${slugA}/matchdays/${matchdayId}`, {
      method: 'GET',
      cookie: memberCookie,
    })
    const payload = (await res.json()) as {
      matchday: { score: { wins: number; losses: number; played: number }; outcome: string }
    }
    expect(payload.matchday.score).toEqual({ wins: 2, losses: 1, played: 3 })
    expect(payload.matchday.outcome).toBe('win')
  })
})

/**
 * `POST …/games` — the escape hatch (§4): `bestOf` was typed wrong, or the series ran longer.
 * §12's collision rule: two people adding the same game at once, the loser gets a 409.
 */
describe('POST /api/teams/:slug/matchdays/:matchId/games', () => {
  const addGame = (matchdayId: string, payload: unknown = {}, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays/${matchdayId}/games`, {
      method: 'POST',
      body: payload,
      cookie,
    })

  async function seed(bestOf = 1): Promise<string> {
    const res = await post(body({ bestOf, opponentName: `Extra-${crypto.randomUUID()}` }))
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    return matchdayId
  }

  test('401 when not signed in', async () => {
    const id = await seed()
    const res = await call(`/api/teams/${slugA}/matchdays/${id}/games`, { method: 'POST' })
    expect(res.status).toBe(401)
  })

  test('404 for another team (§12)', async () => {
    const id = await seed()
    const res = await addGame(id, {}, outsiderCookie)
    expect(res.status).toBe(404)
  })

  test('appends the next index — a Bo1 that ran long gets Game 2', async () => {
    const id = await seed(1)
    const res = await addGame(id)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ idx: 2 })

    const games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))
    expect(games.map((g) => g.idx)).toEqual([1, 2])
  })

  test('a second game for an index that already exists is a 409, not a duplicate (§12)', async () => {
    const id = await seed(1)
    expect((await addGame(id, { idx: 2 })).status).toBe(201)

    const again = await addGame(id, { idx: 2 })
    expect(again.status).toBe(409)

    const games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))
    expect(games.filter((g) => g.idx === 2)).toHaveLength(1)
  })

  test('400 when idx is not a positive whole number', async () => {
    const id = await seed(1)
    expect((await addGame(id, { idx: 0 })).status).toBe(400)
    expect((await addGame(id, { idx: 1.5 })).status).toBe(400)
  })
})

/**
 * `PATCH …/matchdays/:matchId` — metadata, notes, URLs and the archive flag (§12, §14).
 *
 * The permission split is the point: any member edits a live matchday, but *archiving* is the
 * creator-or-captain action (it freezes the row), and an archived row is also creator-or-captain
 * to change. Both rules are `@lol/shared`'s, not this route's — the SPA asks the same question.
 */
describe('PATCH /api/teams/:slug/matchdays/:matchId', () => {
  const patch = (id: string, payload: unknown, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays/${id}`, { method: 'PATCH', body: payload, cookie })

  /**
   * Seeded by the **captain**, so `memberA` is not the creator: the 403 cases need a matchday that
   * is somebody else's, and the edit cases then also prove "any member edits a live one".
   */
  async function seed(
    payload: Record<string, unknown> = {},
    cookie = captainCookie,
  ): Promise<string> {
    const res = await post(
      body({ opponentName: `Patch-${crypto.randomUUID()}`, ...payload }),
      cookie,
    )
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    return matchdayId
  }

  test('401 when not signed in', async () => {
    const id = await seed()
    const res = await call(`/api/teams/${slugA}/matchdays/${id}`, {
      method: 'PATCH',
      body: { note: 'x' },
    })
    expect(res.status).toBe(401)
  })

  test('404 for another team — never 403 (§12)', async () => {
    const id = await seed()
    expect((await patch(id, { note: 'x' }, outsiderCookie)).status).toBe(404)
  })

  test('404 for an unknown id', async () => {
    const res = await patch('00000000-0000-0000-0000-000000000000', { note: 'x' })
    expect(res.status).toBe(404)
  })

  test('a plain member edits metadata, note and URLs (§12)', async () => {
    const id = await seed()
    const res = await patch(id, {
      note: '  sub toplaner, no comms  ',
      multisearchUrl: 'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b',
      startMinute: 20 * 60 + 15,
      playDate: '2026-12-08',
    })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))
    expect(row?.note).toBe('sub toplaner, no comms')
    expect(row?.multisearchUrl).toBe('https://op.gg/de/lol/multisearch/euw2?summoners=a%23b')
    expect(row?.startMinute).toBe(20 * 60 + 15)
    expect(row?.playDate).toBe('2026-12-08')
  })

  test('renaming the opponent moves the matchday to that opponent, folded (§3)', async () => {
    const id = await seed()
    const res = await patch(id, { opponentName: '  Renamed Enemy  ' })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))
    const [opponent] = await ctx.db
      .select()
      .from(opponents)
      .where(eq(opponents.id, row!.opponentId))
    expect(opponent?.name).toBe('Renamed Enemy')
  })

  test('400 when the merged row would be "other" without a label (§3)', async () => {
    const first = await seed({ type: 'other', typeLabel: 'Cup' })
    expect((await patch(first, { typeLabel: null })).status).toBe(400)

    // naming the competition in the same request is fine
    const second = await seed()
    expect((await patch(second, { type: 'other', typeLabel: 'Cup' })).status).toBe(200)
  })

  test('400 for a bad playDate, startMinute or bestOf (§3, §7)', async () => {
    const id = await seed()
    expect((await patch(id, { playDate: 'next tuesday' })).status).toBe(400)
    expect((await patch(id, { startMinute: 1500 })).status).toBe(400)
    expect((await patch(id, { bestOf: 6 })).status).toBe(400)
  })

  test('raising bestOf adds the missing game rows, lowering it deletes none (§4)', async () => {
    const id = await seed({ bestOf: 1 })
    expect((await patch(id, { bestOf: 3 })).status).toBe(200)
    let games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))
    expect(games.map((g) => g.idx)).toEqual([1, 2, 3])

    expect((await patch(id, { bestOf: 1 })).status).toBe(200)
    games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))
    // a corrected series length never destroys a recorded game
    expect(games.map((g) => g.idx)).toEqual([1, 2, 3])
  })

  test('a member cannot archive someone else’s matchday — the captain can (§12)', async () => {
    const id = await seed()
    expect((await patch(id, { status: 'archived' }, memberCookie)).status).toBe(403)

    expect((await patch(id, { status: 'archived' }, captainCookie)).status).toBe(200)
    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))
    expect(row?.status).toBe('archived')
  })

  test('a member’s own matchday can be archived by that member (§12)', async () => {
    const res = await post(body({ opponentName: `Own-${crypto.randomUUID()}` }))
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    expect((await patch(matchdayId, { status: 'archived' }, memberCookie)).status).toBe(200)
  })

  test('an archived matchday is frozen until a captain unlocks it (§12)', async () => {
    const id = await seed()
    await patch(id, { status: 'archived' }, captainCookie)

    expect((await patch(id, { note: 'late thought' }, memberCookie)).status).toBe(403)

    const unlocked = await patch(id, { status: 'scheduled' }, captainCookie)
    expect(unlocked.status).toBe(200)
    expect((await patch(id, { note: 'late thought' }, memberCookie)).status).toBe(200)
  })
})

/**
 * `DELETE …/matchdays/:matchId` — creator or captain (§12). Deletion takes the game rows and the
 * enemy roster with it (cascade), which is exactly why it is the one owned action.
 */
describe('DELETE /api/teams/:slug/matchdays/:matchId', () => {
  const remove = (id: string, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays/${id}`, { method: 'DELETE', cookie })

  /** Seeded by the captain: the 403 case needs a matchday that is somebody else's. */
  async function seed(cookie = captainCookie): Promise<string> {
    const res = await post(body({ opponentName: `Del-${crypto.randomUUID()}` }), cookie)
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    return matchdayId
  }

  test('401 when not signed in', async () => {
    const id = await seed()
    const res = await call(`/api/teams/${slugA}/matchdays/${id}`, { method: 'DELETE' })
    expect(res.status).toBe(401)
  })

  test('404 for another team (§12)', async () => {
    const id = await seed()
    expect((await remove(id, outsiderCookie)).status).toBe(404)
  })

  test('404 for an unknown id', async () => {
    expect((await remove('00000000-0000-0000-0000-000000000000')).status).toBe(404)
  })

  test('a member deleting someone else’s matchday is a 403 (§12)', async () => {
    const id = await seed()
    expect((await remove(id, memberCookie)).status).toBe(403)
    const rows = await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))
    expect(rows).toHaveLength(1)
  })

  test('the creator deletes their own matchday, and the games go with it (§12)', async () => {
    const id = await seed(memberCookie)
    expect((await remove(id, memberCookie)).status).toBe(200)

    expect(await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))).toHaveLength(0)
    expect(await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))).toHaveLength(0)
  })

  test('the captain deletes anyone’s matchday (§12)', async () => {
    const id = await seed()
    expect((await remove(id, captainCookie)).status).toBe(200)
  })
})
