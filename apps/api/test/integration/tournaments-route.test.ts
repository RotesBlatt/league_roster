import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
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
 * `/api/teams/:slug/tournaments` (match-history.md §4.7).
 *
 * Only what HTTP adds is here — the guard matrix and the status codes. Every rule (which kinds
 * exist, what a blank code is, what "Riot cannot be asked" means) lives in `createTournamentFromCode`
 * and is tested there.
 *
 * **Recording a code is a member right**, like entering a match by hand (§10.14): the teammate who
 * knows the code is the one who wants those games to exist, and a captain-only form is a form that
 * does not get filled in at 23:30.
 */

let ctx: TestContext
let server: TestServer
let call: TestServer['call']

const CODE = 'EUW1-2b1a-4c3d'

type Fixture = {
  slug: string
  captainCookie: string
  memberCookie: string
  outsiderCookie: string
}

async function seed(): Promise<Fixture> {
  const captain = await createUser(ctx)
  // an explicit slug: `teams.findFirst()` would hand a second `seed()` the *first* team, and a test
  // that means to use two teams would silently use one
  const slug = `team-${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`
  const teamId = await seedTeam(ctx, { createdBy: captain, slug })
  await addMembership(ctx, { teamId, userId: captain, role: 'captain' })

  const member = await createUser(ctx)
  await addMembership(ctx, { teamId, userId: member })

  const outsider = await createUser(ctx)

  return {
    slug,
    captainCookie: await createSessionCookie(ctx, captain),
    memberCookie: await createSessionCookie(ctx, member),
    outsiderCookie: await createSessionCookie(ctx, outsider),
  }
}

function app(options: { verify?: 'ok' | 'unknown' | 'forbidden' } = {}) {
  const tournamentCode =
    options.verify === 'unknown'
      ? { status: 404 }
      : options.verify === 'forbidden'
        ? { status: 403 }
        : { body: { tournamentCode: CODE, teamSize: 5 } }

  const built = createTestApp(ctx, {
    riot: createFakeRiotClient({ tournamentCode }),
    // a generous bucket: these tests are about guards, not the budget
    riotBucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
  })
  return built
}

const post = (slug: string, cookie: string, body: Record<string, unknown> = {}) =>
  call(`/api/teams/${slug}/tournaments`, {
    method: 'POST',
    cookie,
    body: { code: CODE, kind: 'tournament', name: 'Prime League', ...body },
  })

const get = (slug: string, cookie: string) => call(`/api/teams/${slug}/tournaments`, { cookie })

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  server?.close()
  await ctx.drop()
})

describe('POST /tournaments — the guard', () => {
  test('anonymous gets 401', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    expect((await post(fixture.slug, '')).status).toBe(401)
  })

  test('a non-member gets 404, not 403', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    expect((await post(fixture.slug, fixture.outsiderCookie)).status).toBe(404)
  })

  test('any member may record one, not only a captain (§10.14, decided 2026-11-29)', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    // the same rule as entering a match by hand: the teammate who knows the code is the one who
    // wants the games to exist, and a captain-only form is a form that does not get filled in
    expect((await post(fixture.slug, fixture.memberCookie)).status).toBe(201)
  })

  test('a captain may record one', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    const response = await post(fixture.slug, fixture.captainCookie)

    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({
      code: CODE,
      verified: true,
      tournamentId: expect.any(String),
    })
  })
})

describe('POST /tournaments — what the captain is told', () => {
  test('a code Riot does not know is 422 with a sentence', async () => {
    const fixture = await seed()
    server = app({ verify: 'unknown' })
    call = server.call

    const response = await post(fixture.slug, fixture.captainCookie)

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ message: expect.stringContaining('code') })
  })

  test('a code we cannot verify is stored and reported as unverified', async () => {
    const fixture = await seed()
    server = app({ verify: 'forbidden' })
    call = server.call

    const response = await post(fixture.slug, fixture.captainCookie)

    // degrade, never block (§4.7): our key cannot ask, the captain is not made to wait
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ verified: false })
  })

  test('the same code twice is 409', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    await post(fixture.slug, fixture.captainCookie)
    const second = await post(fixture.slug, fixture.captainCookie)

    expect(second.status).toBe(409)
  })
})

describe('GET /tournaments — what members see', () => {
  test('a member may read the list, and a new team starts empty', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    const response = await get(fixture.slug, fixture.memberCookie)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ tournaments: [] })
  })

  test('a recorded code appears with its tournament and its never-checked state', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    await post(fixture.slug, fixture.captainCookie)
    const body = (await (await get(fixture.slug, fixture.memberCookie)).json()) as {
      tournaments: {
        name: string
        kind: string
        codes: { code: string; lastCheckedAt: string | null; lastGameId: number | null }[]
      }[]
    }

    expect(body.tournaments).toHaveLength(1)
    expect(body.tournaments[0]).toMatchObject({ name: 'Prime League', kind: 'tournament' })
    expect(body.tournaments[0]?.codes).toEqual([
      // null means "never queried" — the UI reads that as "Turnierdaten fehlen"
      { code: CODE, lastCheckedAt: null, lastGameId: null },
    ])
  })

  test('another team’s codes are not readable through this slug', async () => {
    const mine = await seed()
    const theirs = await seed()
    server = app()
    call = server.call

    await post(theirs.slug, theirs.captainCookie, { code: 'EUW1-THEIRS' })
    const body = (await (await get(mine.slug, mine.captainCookie)).json()) as {
      tournaments: unknown[]
    }

    expect(body.tournaments).toEqual([])
  })
})

/** Removing a recorded code (§4.7) — the undo for a paste that was wrong. */
describe('DELETE /tournaments/codes/:code', () => {
  const remove = (slug: string, cookie: string, code: string) =>
    call(`/api/teams/${slug}/tournaments/codes/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      cookie,
    })

  test('anonymous gets 401 and a non-member gets 404', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    expect((await remove(fixture.slug, '', CODE)).status).toBe(401)
    expect((await remove(fixture.slug, fixture.outsiderCookie, CODE)).status).toBe(404)
  })

  test('a member may remove one, and the list is empty afterwards', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    await post(fixture.slug, fixture.memberCookie)
    const response = await remove(fixture.slug, fixture.memberCookie, CODE)

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ unlinkedGames: 0, removedTournament: true })

    const body = (await (await get(fixture.slug, fixture.memberCookie)).json()) as {
      tournaments: unknown[]
    }
    expect(body.tournaments).toEqual([])
  })

  test('another team’s code is 404 — removal cannot cross the tenant', async () => {
    const mine = await seed()
    const theirs = await seed()
    server = app()
    call = server.call

    await post(theirs.slug, theirs.captainCookie, { code: 'EUW1-THEIRS' })

    expect((await remove(mine.slug, mine.memberCookie, 'EUW1-THEIRS')).status).toBe(404)
    const body = (await (await get(theirs.slug, theirs.memberCookie)).json()) as {
      tournaments: { codes: { code: string }[] }[]
    }
    expect(body.tournaments[0]?.codes).toHaveLength(1)
  })

  test('an unknown code is 404', async () => {
    const fixture = await seed()
    server = app()
    call = server.call

    expect((await remove(fixture.slug, fixture.memberCookie, 'nope')).status).toBe(404)
  })
})
