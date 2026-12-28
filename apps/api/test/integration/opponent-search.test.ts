import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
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
 * `GET /api/teams/:slug/opponents?q=` — the opponent suggestions for the new-matchday form
 * (matchday-form-ux.md §2): substring search over the team's opponents, top 8, most recently
 * played first. Free text stays allowed — the endpoint only suggests, it never gates.
 */
let ctx: TestContext
let server: TestServer
let call: TestServer['call']

let slugA: string
let memberCookie: string
let outsiderCookie: string

const now = new Date('2026-01-01T00:00:00Z')

let teamIdA: string

/** Insert an opponent directly — the search reads the table, not the create flow. */
async function addOpponent(name: string, createdAt: Date = now): Promise<string> {
  const id = crypto.randomUUID()
  await ctx.db.insert(opponents).values({ id, teamId: teamIdA, name, createdAt })
  return id
}

const search = (q: string | null, cookie = memberCookie) =>
  call(`/api/teams/${slugA}/opponents${q === null ? '' : `?q=${encodeURIComponent(q)}`}`, {
    method: 'GET',
    cookie,
  })

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
  call = server.call

  const captain = await createUser(ctx, { name: 'Captain A' })
  const member = await createUser(ctx, { name: 'Member A' })
  const outsider = await createUser(ctx, { name: 'Outsider' })

  slugA = `a-${crypto.randomUUID().slice(0, 8)}`
  teamIdA = await seedTeam(ctx, { createdBy: captain, slug: slugA, name: 'Team A' })
  await addMembership(ctx, { teamId: teamIdA, userId: captain, role: 'captain' })
  await addMembership(ctx, { teamId: teamIdA, userId: member })
  memberCookie = await createSessionCookie(ctx, member)
  outsiderCookie = await createSessionCookie(ctx, outsider)

  // nine opponents, so the top-8 cap is observable; playDates decide the order
  const names = ['Anes', 'Anse', 'other', 'Zebra', 'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']
  for (const name of names) await addOpponent(name)

  // "played" matchdays: Zebra most recently, then Anes, then Alpha; the rest unplayed
  const ids = await ctx.db.select({ id: opponents.id, name: opponents.name }).from(opponents)
  const idOf = (name: string) => ids.find((row) => row.name === name)!.id
  const played = async (name: string, playDate: string) => {
    await ctx.db.insert(matchdays).values({
      id: crypto.randomUUID(),
      teamId: teamIdA,
      opponentId: idOf(name),
      type: 'scrim',
      typeLabel: null,
      playDate,
      startMinute: 19 * 60,
      bestOf: 3,
      status: 'scheduled',
      multisearchUrl: null,
      draftUrl: null,
      note: null,
      createdBy: null,
      createdAt: now,
      updatedAt: now,
    })
  }
  await played('Anes', '2026-03-01')
  await played('Zebra', '2026-04-01')
  await played('Alpha', '2026-02-01')
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('GET /api/teams/:slug/opponents?q=', () => {
  test('401 when not signed in', async () => {
    const res = await call(`/api/teams/${slugA}/opponents?q=`, { method: 'GET' })
    expect(res.status).toBe(401)
  })

  test('404 for a team the caller is not a member of (§12)', async () => {
    const res = await search('', outsiderCookie)
    expect(res.status).toBe(404)
  })

  test('empty q returns the recent opponents, most recently played first, top 8', async () => {
    const res = await search('')
    expect(res.status).toBe(200)
    const payload = (await res.json()) as { opponents: { id: string; name: string }[] }
    expect(payload.opponents).toHaveLength(8)
    // Zebra (2026-04) and Anes (2026-03) lead by playDate; unplayed ones follow by createdAt
    expect(payload.opponents.map((o) => o.name).slice(0, 3)).toEqual(['Zebra', 'Anes', 'Alpha'])
  })

  test('q filters by substring, case-insensitively', async () => {
    const res = await search('AN')
    const payload = (await res.json()) as { opponents: { name: string }[] }
    expect(payload.opponents.map((o) => o.name).sort()).toEqual(['Anes', 'Anse'])
  })

  test('the fold is the same lower(btrim(name)) as the create path (§3)', async () => {
    // " anes " is stored as "Anes"; a query with surrounding space must still match it
    const res = await search('  anes  ')
    const payload = (await res.json()) as { opponents: { name: string }[] }
    expect(payload.opponents.map((o) => o.name)).toEqual(['Anes'])
  })

  test('LIKE wildcards in q are literal, not patterns', async () => {
    await addOpponent('100%')
    const res = await search('100%')
    const payload = (await res.json()) as { opponents: { name: string }[] }
    expect(payload.opponents.map((o) => o.name)).toEqual(['100%'])
  })

  test('another team’s opponents never appear', async () => {
    const captainB = await createUser(ctx, { name: 'Captain B' })
    const slugB = `b-${crypto.randomUUID().slice(0, 8)}`
    const teamIdB = await seedTeam(ctx, { createdBy: captainB, slug: slugB, name: 'Team B' })
    await addMembership(ctx, { teamId: teamIdB, userId: captainB, role: 'captain' })
    await ctx.db
      .insert(opponents)
      .values({ id: crypto.randomUUID(), teamId: teamIdB, name: 'Anes', createdAt: now })

    const res = await search('anes')
    const payload = (await res.json()) as { opponents: { name: string }[] }
    expect(payload.opponents).toHaveLength(1) // only team A's Anes
  })
})
