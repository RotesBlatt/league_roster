import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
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
 * `PATCH /api/teams/:slug/matches/:matchId/annotation` — the manual note on a game
 * (match-history.md §5.5, §9).
 *
 * Three things are pinned here and nothing else: **the guard** (a stranger cannot write, and a
 * member cannot annotate a game this team never played), **the upsert** (the first note creates the
 * row, the second replaces it without touching `taggedKind`), and **the team boundary** (the same
 * match keeps one note per team).
 */
let ctx: TestContext
let server: TestServer
let call: TestServer['call']

let teamAId: string
let teamBId: string
let slugA: string
let captainA: string
let memberA: string
let strangerB: string
let captainB: string

let memberCookie: string
let outsiderCookie: string

let matchAId: string
let matchBId: string

async function addAccount(userId: string, label: string): Promise<string> {
  const puuid = `puuid-${label}-${crypto.randomUUID().slice(0, 8)}`
  await ctx.db.execute(sql`
    insert into riot_account ("id", "userId", "gameName", "tagLine", "puuid", "createdAt")
    values (${crypto.randomUUID()}, ${userId}, ${label}, 'EUW', ${puuid}, now())
  `)
  return puuid
}

async function seedRiotMatch(riotMatchId: string, puuid: string): Promise<string> {
  const id = crypto.randomUUID()
  await ctx.db.execute(sql`
    insert into "match"
      ("id", "source", "riotMatchId", "platformId", "gameStartAt", "durationSeconds",
       "queueId", "gameType", "fetchedAt")
    values (${id}, 'riot', ${riotMatchId}, 'euw1', now() - interval '1 hour', 1800,
            440, 'MATCHED_GAME', now())
  `)
  await ctx.db.execute(sql`
    insert into match_participant
      ("id", "matchId", "side", "slot", "puuid", "teamPosition", "championId", "win")
    values (${crypto.randomUUID()}, ${id}, 100, 1, ${puuid}, 'TOP', 103, true)
  `)
  return id
}

const patch = (matchId: string, payload: unknown, cookie = memberCookie) =>
  call(`/api/teams/${slugA}/matches/${matchId}/annotation`, {
    method: 'PATCH',
    body: payload,
    cookie,
  })

const annotation = async (matchId: string, teamId: string) => {
  const rows = await ctx.db.execute<{
    note: string | null
    taggedKind: string | null
    updatedBy: string | null
    updatedAt: Date
  }>(sql`
    select "note", "taggedKind", "updatedBy", "updatedAt"
    from match_annotation
    where "matchId" = ${matchId} and "teamId" = ${teamId}
  `)
  return [...rows][0]
}

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
  call = server.call

  captainA = await createUser(ctx, { name: 'Captain A' })
  memberA = await createUser(ctx, { name: 'Member A' })
  captainB = await createUser(ctx, { name: 'Captain B' })
  strangerB = await createUser(ctx, { name: 'Stranger B' })
  const outsider = await createUser(ctx, { name: 'Outsider' })

  slugA = `a-${crypto.randomUUID().slice(0, 8)}`
  teamAId = await seedTeam(ctx, { createdBy: captainA, slug: slugA, name: 'Team A' })
  await addMembership(ctx, { teamId: teamAId, userId: captainA, role: 'captain' })
  await addMembership(ctx, { teamId: teamAId, userId: memberA })

  const slugB = `b-${crypto.randomUUID().slice(0, 8)}`
  teamBId = await seedTeam(ctx, { createdBy: captainB, slug: slugB, name: 'Team B' })
  await addMembership(ctx, { teamId: teamBId, userId: captainB, role: 'captain' })
  await addMembership(ctx, { teamId: teamBId, userId: strangerB })

  memberCookie = await createSessionCookie(ctx, memberA)
  outsiderCookie = await createSessionCookie(ctx, outsider)

  matchAId = await seedRiotMatch(
    `EUW1_A_${crypto.randomUUID().slice(0, 8)}`,
    await addAccount(memberA, 'A'),
  )
  matchBId = await seedRiotMatch(
    `EUW1_B_${crypto.randomUUID().slice(0, 8)}`,
    await addAccount(strangerB, 'B'),
  )
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('the guard', () => {
  test('signed out is 401 and writes nothing', async () => {
    const response = await call(`/api/teams/${slugA}/matches/${matchAId}/annotation`, {
      method: 'PATCH',
      body: { note: 'secret' },
    })
    expect(response.status).toBe(401)
    expect(await annotation(matchAId, teamAId)).toBeUndefined()
  })

  test('not a member is 404 and writes nothing', async () => {
    const response = await patch(matchAId, { note: 'not mine' }, outsiderCookie)
    expect(response.status).toBe(404)
    expect(await annotation(matchAId, teamAId)).toBeUndefined()
  })

  test('a game this team never played is 404, not a foreign annotation', async () => {
    const response = await patch(matchBId, { note: 'peeking' })
    expect(response.status).toBe(404)
    expect(await annotation(matchBId, teamAId)).toBeUndefined()
  })
})

describe('the write', () => {
  test('a plain member may write the first note — no captain needed (§10.14)', async () => {
    const response = await patch(matchAId, { note: '  good draft  ' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ note: 'good draft' })

    const row = await annotation(matchAId, teamAId)
    expect(row).toMatchObject({ note: 'good draft', taggedKind: null, updatedBy: memberA })
  })

  test('a second write replaces the note and keeps the kind and the team', async () => {
    await ctx.db.execute(sql`
      update match_annotation
      set "taggedKind" = 'scrim'
      where "matchId" = ${matchAId} and "teamId" = ${teamAId}
    `)

    const response = await patch(matchAId, { note: 'bad draft' })
    expect(response.status).toBe(200)

    const row = await annotation(matchAId, teamAId)
    // replacing the note must not quietly erase the human tag next to it
    expect(row).toMatchObject({ note: 'bad draft', taggedKind: 'scrim' })
  })

  test('an empty note clears it back to null rather than storing ""', async () => {
    const response = await patch(matchAId, { note: '   ' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ note: null })
    expect((await annotation(matchAId, teamAId))?.note).toBeNull()
  })

  test('a note longer than the limit is refused, and the old one survives', async () => {
    await patch(matchAId, { note: 'keep me' })

    const response = await patch(matchAId, { note: 'x'.repeat(501) })
    expect(response.status).toBe(400)
    expect((await annotation(matchAId, teamAId))?.note).toBe('keep me')
  })

  test('the same match keeps one note per team', async () => {
    // the match has no teamId by design, so two teams that met each keep their own opinion (§5.5)
    await ctx.db.execute(sql`
      insert into match_annotation ("matchId", "teamId", "note", "updatedAt")
      values (${matchAId}, ${teamBId}, 'their view', now())
    `)

    await patch(matchAId, { note: 'our view' })

    expect((await annotation(matchAId, teamAId))?.note).toBe('our view')
    expect((await annotation(matchAId, teamBId))?.note).toBe('their view')
  })
})
