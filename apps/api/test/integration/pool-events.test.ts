import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { TeamEvent } from '../../src/realtime/bus.ts'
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
 * Pool writes publish a `pools` hint (realtime.md §12). A pool belongs to the person, not a team,
 * so the save must reach every team where the owner is an active member — and nowhere else.
 */
let ctx: TestContext
let server: TestServer

const body = (version: number) => ({
  version,
  lists: { main: [1], situational: [], blind: [], wip: [] },
})

const put = (cookie: string, payload: unknown) =>
  server.call('/api/pools', { method: 'PUT', cookie, body: payload as Record<string, unknown> })

/** Collects every event published for one team while the test runs. */
function watch(teamId: string): TeamEvent[] {
  const seen: TeamEvent[] = []
  server.bus.subscribe({ teamId }, (event) => seen.push(event))
  return seen
}

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('PUT /api/pools publishes pools', () => {
  test('a save reaches every team where the owner is an active member', async () => {
    const userId = await createUser(ctx, { name: 'Two Teams' })
    const teamA = await seedTeam(ctx, { createdBy: userId, slug: 'team-a' })
    const teamB = await seedTeam(ctx, { createdBy: userId, slug: 'team-b' })
    const teamDisabled = await seedTeam(ctx, { createdBy: userId, slug: 'team-disabled' })
    await addMembership(ctx, { teamId: teamA, userId })
    await addMembership(ctx, { teamId: teamB, userId })
    await addMembership(ctx, { teamId: teamDisabled, userId, status: 'disabled' })
    const cookie = await createSessionCookie(ctx, userId)

    const seenA = watch(teamA)
    const seenB = watch(teamB)
    const seenDisabled = watch(teamDisabled)

    expect((await put(cookie, body(0))).status).toBe(200)

    expect(seenA).toEqual([{ teamId: teamA, kind: 'pools' }])
    expect(seenB).toEqual([{ teamId: teamB, kind: 'pools' }])
    expect(seenDisabled).toEqual([])
  })

  test('a signed-in person with no team saves, and publishes nothing', async () => {
    const userId = await createUser(ctx, { name: 'No Team' })
    const cookie = await createSessionCookie(ctx, userId)
    // there is no team to subscribe to; proving the save still works is the assertion here
    expect((await put(cookie, body(0))).status).toBe(200)
  })

  test('a stale version is refused and publishes nothing', async () => {
    const userId = await createUser(ctx, { name: 'Stale' })
    const teamId = await seedTeam(ctx, { createdBy: userId, slug: 'team-stale' })
    await addMembership(ctx, { teamId, userId })
    const cookie = await createSessionCookie(ctx, userId)
    const seen = watch(teamId)

    expect((await put(cookie, body(0))).status).toBe(200)
    seen.length = 0

    expect((await put(cookie, body(0))).status).toBe(409)
    expect(seen).toEqual([])
  })
})
