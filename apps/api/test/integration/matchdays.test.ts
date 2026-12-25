import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import {
  enemyPlayers,
  matchdays,
  matchGames,
  opponents,
  riotAccounts,
  teams,
} from '../../src/db/schema.ts'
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
    // `today` is the team's date and rides along for the SPA's default window (§7)
    expect(await res.json()).toEqual({ today: expect.any(String), matchdays: [] })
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

  /**
   * §19 #8: the link is the one thing typed before the game, so the create form accepts it — and it
   * lands on the **opponent** too, exactly like the import route (§9): knowledge about the team,
   * not about one evening.
   */
  test('a pasted multisearch URL lands on the opponent too (§19 #8)', async () => {
    const res = await post(body({ multisearchUrl: MULTISEARCH_URL }))
    expect(res.status).toBe(201)
    const opponentId = await opponentIdOf(res)
    const [opponent] = await ctx.db.select().from(opponents).where(eq(opponents.id, opponentId!))
    expect(opponent?.multisearchUrl).toBe(MULTISEARCH_URL)
  })

  test('the newest pasted link wins, and no link leaves the stored one alone', async () => {
    const other = MULTISEARCH_URL.replace('SamuRat%23G314', 'Someone%23else')

    await post(body({ multisearchUrl: MULTISEARCH_URL }))
    const opponentId = await opponentIdOf(
      await post(body({ playDate: '2027-03-01', multisearchUrl: other })),
    )

    const stored = async () =>
      (await ctx.db.select().from(opponents).where(eq(opponents.id, opponentId!)))[0]
        ?.multisearchUrl

    // a newer paste replaces the stored link — the import route overwrites the same way
    expect(await stored()).toBe(other)

    // creating without a link never blanks the opponent's stored one
    await post(body({ playDate: '2027-04-01' }))
    expect(await stored()).toBe(other)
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

  /**
   * The region the enemy's op.gg/deeplol links need (§8.1), derived from the team's **own accounts**:
   * a scrim opponent plays on our server, and nobody types a region per matchday. No accounts at all
   * falls back to the default rather than to a broken link.
   */
  test('the detail carries the team’s platform, read from its players’ accounts (§5.2, §8.1)', async () => {
    const captainId = await createUser(ctx, { name: `Captain ${crypto.randomUUID()}` })
    await addMembership(ctx, { teamId: teamAId, userId: captainId, role: 'captain' })
    await ctx.db.insert(riotAccounts).values([
      {
        id: crypto.randomUUID(),
        userId: memberA,
        gameName: 'MemberMain',
        tagLine: 'EUW',
        platform: 'na1',
        puuid: crypto.randomUUID(),
        createdAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        userId: captainId,
        gameName: 'CaptainMain',
        tagLine: 'EUW',
        platform: 'na1',
        puuid: crypto.randomUUID(),
        createdAt: new Date(),
      },
    ])

    const id = await created({ opponentName: 'Platformed' })
    const payload = (await (await detail(id)).json()) as { matchday: { platform: string } }
    expect(payload.matchday.platform).toBe('na1')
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

  test('an archived matchday refuses a game edit with the archive sentence (§12)', async () => {
    const { matchdayId, gameId } = await seedGame()
    await call(`/api/teams/${slugA}/matchdays/${matchdayId}`, {
      method: 'PATCH',
      body: { status: 'archived' },
      cookie: captainCookie,
    })

    expect((await record(matchdayId, gameId, { result: 'win' }, captainCookie)).status).toBe(403)
    const res = await record(matchdayId, gameId, { result: 'win' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      message: 'This matchday is archived — a captain has to unlock it first.',
    })

    const [row] = await ctx.db.select().from(matchGames).where(eq(matchGames.id, gameId))
    expect(row?.result).toBeNull()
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

  test('an archived matchday refuses a new game row (§12)', async () => {
    const id = await seed(1)
    await call(`/api/teams/${slugA}/matchdays/${id}`, {
      method: 'PATCH',
      body: { status: 'archived' },
      cookie: captainCookie,
    })

    expect((await addGame(id, {}, captainCookie)).status).toBe(403)
    const res = await addGame(id)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      message: 'This matchday is archived — a captain has to unlock it first.',
    })

    const games = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))
    expect(games.map((g) => g.idx)).toEqual([1])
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

  test('even a captain must unarchive before editing an archived matchday (§12)', async () => {
    const id = await seed()
    await patch(id, { status: 'archived' }, captainCookie)

    const refused = await patch(id, { note: 'late thought' }, captainCookie)
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({
      message: 'This matchday is archived — a captain has to unlock it first.',
    })

    // unarchiving together with an edit is refused too: one step at a time
    expect((await patch(id, { status: 'scheduled', note: 'late' }, captainCookie)).status).toBe(403)

    expect((await patch(id, { status: 'scheduled' }, captainCookie)).status).toBe(200)
    expect((await patch(id, { note: 'late thought' }, captainCookie)).status).toBe(200)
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

/** The pasted string from matchdays.md §5, verbatim: `+` spaces, `%23` hashes, `%2C` separators. */
const MULTISEARCH_URL =
  'https://op.gg/de/lol/multisearch/euw2?summoners=Chimmi+Changa%23POA%2CEkstase%237575%2CJeremylord%23lord%2CKhalid+Kashmir%23187%2CSamuRat%23G314'

/**
 * The import (§5): paste, preview, confirm — never a silent commit. The diff rule lives in
 * `diffEnemyImport` and is unit tested; what is pinned here is that the route writes it and that a
 * re-paste cannot delete a row or overwrite a role a human assigned.
 */
describe('POST /api/teams/:slug/matchdays/:matchId/enemy-players/import', () => {
  const importInto = (id: string, payload: unknown, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays/${id}/enemy-players/import`, {
      method: 'POST',
      body: payload,
      cookie,
    })

  async function seed(): Promise<string> {
    const res = await post(body({ opponentName: `Import-${crypto.randomUUID()}` }))
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    return matchdayId
  }

  const roster = (matchdayId: string) =>
    ctx.db.select().from(enemyPlayers).where(eq(enemyPlayers.matchId, matchdayId))

  test('401 when not signed in', async () => {
    const id = await seed()
    const res = await call(`/api/teams/${slugA}/matchdays/${id}/enemy-players/import`, {
      method: 'POST',
      body: { multisearchUrl: MULTISEARCH_URL },
    })
    expect(res.status).toBe(401)
  })

  test('404 for another team (§12)', async () => {
    const id = await seed()
    const res = await importInto(id, { multisearchUrl: MULTISEARCH_URL }, outsiderCookie)
    expect(res.status).toBe(404)
  })

  test('a member pastes the link and five unassigned players appear (§5, §6)', async () => {
    const id = await seed()
    const res = await importInto(id, { multisearchUrl: MULTISEARCH_URL })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      added: 5,
      kept: 0,
      ignored: 0,
      warnings: [],
    })

    const rows = await roster(id)
    expect(rows.map((r) => `${r.gameName}#${r.tagLine}`).sort()).toEqual([
      'Chimmi Changa#POA',
      'Ekstase#7575',
      'Jeremylord#lord',
      'Khalid Kashmir#187',
      'SamuRat#G314',
    ])
    // the link carries no roles, so nothing is guessed (§6)
    expect(rows.every((r) => r.position === null && r.kind === 'player' && !r.ignored)).toBe(true)
  })

  test('the pasted URL is stored verbatim, not rebuilt (§5.1)', async () => {
    const id = await seed()
    await importInto(id, { multisearchUrl: MULTISEARCH_URL })
    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))
    expect(row?.multisearchUrl).toBe(MULTISEARCH_URL)
  })

  /**
   * The link is knowledge about the **opponent**, not about one evening (§9, §5.1): paste it once and
   * the next scrim against them already has it, which is what lets the UI collapse the paste box.
   */
  test('the pasted URL is stored on the opponent, so the next matchday against them has it', async () => {
    const first = await seed()
    await importInto(first, { multisearchUrl: MULTISEARCH_URL })

    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, first))
    const [opponent] = await ctx.db
      .select()
      .from(opponents)
      .where(eq(opponents.id, row!.opponentId))
    expect(opponent?.multisearchUrl).toBe(MULTISEARCH_URL)

    // a brand-new matchday against the same opponent carries the link in its read
    const second = await post(
      body({ opponentName: opponent!.name, playDate: '2027-03-01', bestOf: 1 }),
    )
    const { matchdayId } = (await second.json()) as { matchdayId: string }
    const payload = (await (
      await call(`/api/teams/${slugA}/matchdays/${matchdayId}`, {
        method: 'GET',
        cookie: memberCookie,
      })
    ).json()) as { matchday: { opponentMultisearchUrl: string | null } }
    expect(payload.matchday.opponentMultisearchUrl).toBe(MULTISEARCH_URL)
  })

  test('importing a plain list leaves the opponent’s stored link alone', async () => {
    const id = await seed()
    await importInto(id, { multisearchUrl: MULTISEARCH_URL })
    await importInto(id, { accounts: 'Someone Else#1234' })

    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))
    const [opponent] = await ctx.db
      .select()
      .from(opponents)
      .where(eq(opponents.id, row!.opponentId))
    expect(opponent?.multisearchUrl).toBe(MULTISEARCH_URL)
  })

  test('an archived matchday refuses an import (§12)', async () => {
    const id = await seed()
    await call(`/api/teams/${slugA}/matchdays/${id}`, {
      method: 'PATCH',
      body: { status: 'archived' },
      cookie: captainCookie,
    })

    expect((await importInto(id, { multisearchUrl: MULTISEARCH_URL }, captainCookie)).status).toBe(
      403,
    )
    const res = await importInto(id, { multisearchUrl: MULTISEARCH_URL })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      message: 'This matchday is archived — a captain has to unlock it first.',
    })
    expect(await roster(id)).toHaveLength(0)
  })

  test('a short list comes back with its warning (§5.2)', async () => {
    const id = await seed()
    const res = await importInto(id, {
      multisearchUrl: MULTISEARCH_URL.replace('%2CSamuRat%23G314', '').replace(
        '%2CKhalid+Kashmir%23187',
        '',
      ),
    })
    expect(res.status).toBe(200)
    const payload = (await res.json()) as { added: number; warnings: string[] }
    expect(payload.added).toBe(3)
    expect(payload.warnings.join(' ')).toContain('a full roster has 5')
  })

  test('a plain list of Name#TAG works too — what people have after asking in Discord (§17.3)', async () => {
    const id = await seed()
    const res = await importInto(id, { accounts: 'Chimmi Changa#POA\nEkstase#7575' })
    expect(res.status).toBe(200)
    const payload = (await res.json()) as { added: number }
    expect(payload.added).toBe(2)
  })

  test('400 when the URL is not a multisearch link, and 400 when there is nothing to import', async () => {
    const id = await seed()
    expect((await importInto(id, { multisearchUrl: 'https://op.gg/de/lol/summoner' })).status).toBe(
      400,
    )
    expect((await importInto(id, { multisearchUrl: 'nonsense' })).status).toBe(400)
    expect((await importInto(id, {})).status).toBe(400)
  })

  test('a re-paste preserves a manual role, ignores the vanished account, adds the new one (§5.3)', async () => {
    const id = await seed()
    await importInto(id, { multisearchUrl: MULTISEARCH_URL })

    // a human assigns a role — that is a fact, and the re-paste must not touch it
    const before = await roster(id)
    const chimmi = before.find((r) => r.gameName === 'Chimmi Changa')!
    await call(`/api/teams/${slugA}/matchdays/${id}/enemy-players/${chimmi.id}`, {
      method: 'PATCH',
      body: { position: 'TOP' },
      cookie: memberCookie,
    })

    // they fixed a typo and dropped one account from their list
    const renamed = MULTISEARCH_URL.replace('Chimmi+Changa%23POA', 'Chimmi+Changa%23NEW')
    const shortened = renamed.replace('%2CSamuRat%23G314', '')
    const res = await importInto(id, { multisearchUrl: shortened })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ added: 1, ignored: 2 })

    const after = await roster(id)
    expect(after).toHaveLength(6)

    // the old row survives, hidden, with its role intact
    const old = after.find((r) => r.tagLine === 'POA')!
    expect(old.ignored).toBe(true)
    expect(old.position).toBe('TOP')

    // the vanished account is ignored, never deleted
    expect(after.find((r) => r.gameName === 'SamuRat')?.ignored).toBe(true)
    // and the renamed one is a new row with no role
    expect(after.find((r) => r.gameName === 'Chimmi Changa' && r.tagLine === 'NEW')?.position).toBe(
      null,
    )
  })
})

/**
 * Enemy roles (§6): assignable, never inferred from a Riot ID, ordered by `ROLES` at render.
 * One cross-field rule — a coach has no position (§6.1).
 */
describe('PATCH /api/teams/:slug/matchdays/:matchId/enemy-players/:playerId', () => {
  const setRole = (matchdayId: string, playerId: string, payload: unknown, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays/${matchdayId}/enemy-players/${playerId}`, {
      method: 'PATCH',
      body: payload,
      cookie,
    })

  async function seeded(): Promise<{ matchdayId: string; playerId: string }> {
    const res = await post(body({ opponentName: `Role-${crypto.randomUUID()}` }))
    const { matchdayId } = (await res.json()) as { matchdayId: string }
    await call(`/api/teams/${slugA}/matchdays/${matchdayId}/enemy-players/import`, {
      method: 'POST',
      body: { accounts: 'Chimmi Changa#POA\nEkstase#7575' },
      cookie: memberCookie,
    })
    const [row] = await ctx.db
      .select()
      .from(enemyPlayers)
      .where(eq(enemyPlayers.matchId, matchdayId))
    return { matchdayId, playerId: row!.id }
  }

  test('401 when not signed in', async () => {
    const { matchdayId, playerId } = await seeded()
    const res = await call(
      `/api/teams/${slugA}/matchdays/${matchdayId}/enemy-players/${playerId}`,
      { method: 'PATCH', body: { position: 'TOP' } },
    )
    expect(res.status).toBe(401)
  })

  test('404 for another team, 404 for a player of another matchday (§12)', async () => {
    const { matchdayId, playerId } = await seeded()
    expect((await setRole(matchdayId, playerId, { position: 'TOP' }, outsiderCookie)).status).toBe(
      404,
    )

    const other = await seeded()
    expect((await setRole(other.matchdayId, playerId, { position: 'TOP' })).status).toBe(404)
  })

  test('a member assigns a role (§12)', async () => {
    const { matchdayId, playerId } = await seeded()
    const res = await setRole(matchdayId, playerId, { position: 'MID', kind: 'player' })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(enemyPlayers).where(eq(enemyPlayers.id, playerId))
    expect(row?.position).toBe('MID')
  })

  test('an archived matchday refuses an enemy role change (§12)', async () => {
    const { matchdayId, playerId } = await seeded()
    await call(`/api/teams/${slugA}/matchdays/${matchdayId}`, {
      method: 'PATCH',
      body: { status: 'archived' },
      cookie: captainCookie,
    })

    expect((await setRole(matchdayId, playerId, { position: 'TOP' }, captainCookie)).status).toBe(
      403,
    )
    const res = await setRole(matchdayId, playerId, { position: 'TOP' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      message: 'This matchday is archived — a captain has to unlock it first.',
    })

    const [row] = await ctx.db.select().from(enemyPlayers).where(eq(enemyPlayers.id, playerId))
    expect(row?.position).toBeNull()
  })

  test('a sub keeps a position; hiding an account is one flag (§5.4, §6.1)', async () => {
    const { matchdayId, playerId } = await seeded()
    expect((await setRole(matchdayId, playerId, { kind: 'sub', position: 'ADC' })).status).toBe(200)
    expect((await setRole(matchdayId, playerId, { ignored: true })).status).toBe(200)

    const [row] = await ctx.db.select().from(enemyPlayers).where(eq(enemyPlayers.id, playerId))
    expect(row?.kind).toBe('sub')
    expect(row?.ignored).toBe(true)
  })

  test('400 when a coach would keep a position (§6.1)', async () => {
    const { matchdayId, playerId } = await seeded()
    await setRole(matchdayId, playerId, { position: 'TOP' })
    expect((await setRole(matchdayId, playerId, { kind: 'coach' })).status).toBe(400)
    expect((await setRole(matchdayId, playerId, { kind: 'coach', position: null })).status).toBe(
      200,
    )
  })

  test('400 for a position or kind that is not in the vocabulary (§16)', async () => {
    const { matchdayId, playerId } = await seeded()
    expect((await setRole(matchdayId, playerId, { position: 'JUNGLE' })).status).toBe(400)
    expect((await setRole(matchdayId, playerId, { kind: 'substitute' })).status).toBe(400)
  })

  test('the detail read sorts the enemy roster by role, not by paste order (§6)', async () => {
    const { matchdayId, playerId } = await seeded()
    const others = await ctx.db
      .select()
      .from(enemyPlayers)
      .where(eq(enemyPlayers.matchId, matchdayId))
    const second = others.find((r) => r.id !== playerId)!
    await setRole(matchdayId, playerId, { position: 'SUP' })
    await setRole(matchdayId, second.id, { position: 'TOP' })

    const res = await call(`/api/teams/${slugA}/matchdays/${matchdayId}`, {
      method: 'GET',
      cookie: memberCookie,
    })
    const payload = (await res.json()) as {
      matchday: { enemyPlayers: { position: string | null }[] }
    }
    expect(payload.matchday.enemyPlayers.map((p) => p.position)).toEqual(['TOP', 'SUP'])
  })
})

/**
 * The archive view's filters (§10.4, §14): `?type=&from=&to=`.
 *
 * The route is *unfiltered by default* on purpose. "Last 90 days" is a view decision, and a default
 * invented here would also be applied to the head-to-head query later. The SPA computes its window
 * from the team's clock (§7) and puts it in the URL, where it is visible and shareable.
 */
describe('GET /api/teams/:slug/matchdays?type=&from=&to=', () => {
  const listWith = (query: string, cookie = memberCookie) =>
    call(`/api/teams/${slugA}/matchdays${query}`, { method: 'GET', cookie })

  const ids = async (query: string): Promise<string[]> => {
    const res = await listWith(query)
    const payload = (await res.json()) as { matchdays: { id: string }[] }
    return payload.matchdays.map((row) => row.id)
  }

  beforeAll(async () => {
    // a window of its own, so nothing created by the other blocks can leak into these assertions
    await post(body({ opponentName: 'Filter Scrim', playDate: '2027-02-10', type: 'scrim' }))
    await post(
      body({
        opponentName: 'Filter League',
        playDate: '2027-02-20',
        type: 'prime_league',
        bestOf: 1,
      }),
    )
  })

  test('from/to are inclusive bounds on playDate', async () => {
    const within = await ids('?from=2027-02-01&to=2027-02-15')
    const all = await ids('')
    const scrim = await ctx.db.select().from(matchdays).where(eq(matchdays.playDate, '2027-02-10'))

    expect(within).toEqual([scrim[0]!.id])
    expect(all.length).toBeGreaterThan(within.length)
  })

  test('type narrows the archive to one competition (§10.2)', async () => {
    const rows = await ids('?type=prime_league')
    const leagues = await ctx.db.select().from(matchdays).where(eq(matchdays.type, 'prime_league'))
    expect(rows.sort()).toEqual(leagues.map((row) => row.id).sort())
    expect(rows.length).toBeGreaterThan(0)
  })

  test('the two filters compose', async () => {
    const rows = await ids('?type=prime_league&from=2027-02-01&to=2027-02-28')
    expect(rows).toHaveLength(1)
    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, rows[0]!))
    expect(row?.type).toBe('prime_league')
    expect(row?.playDate).toBe('2027-02-20')
  })

  test('400 for a date that is not a date, and for an unknown type', async () => {
    expect((await listWith('?from=yesterday')).status).toBe(400)
    expect((await listWith('?to=2027-13-01')).status).toBe(400)
    expect((await listWith('?type=couch_coop')).status).toBe(400)
  })
})

/**
 * The list also answers **the team's today** (§7): the SPA's "last 90 days" default must be built
 * from the team's wall clock, never from `Date.now()` in the browser — the same reason the planner's
 * weeks are computed server-side. Two zones far apart prove the team's zone is what is used.
 */
describe('GET /api/teams/:slug/matchdays returns the team’s today', () => {
  test('today is the team’s date, not the server’s noon', async () => {
    const today = async (timezone: string): Promise<string> => {
      await ctx.db.update(teams).set({ timezone }).where(eq(teams.id, teamAId))
      const res = await call(`/api/teams/${slugA}/matchdays`, {
        method: 'GET',
        cookie: memberCookie,
      })
      const payload = (await res.json()) as { today: string }
      return payload.today
    }

    // 25 hours apart: whatever the instant, these two zones cannot be on the same date
    const east = await today('Pacific/Kiritimati')
    const west = await today('Pacific/Midway')

    expect(east).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(east).not.toBe(west)
    await ctx.db.update(teams).set({ timezone: 'Europe/Berlin' }).where(eq(teams.id, teamAId))
  })
})
