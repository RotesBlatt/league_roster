import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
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
 * Membership changes publish both `roster` and `planner` (realtime.md §12 extension): the member
 * list/picker and the roster change, and the planner's active-roster chase list changes with them.
 * The two ways a membership moves are a captain's member edit and an invite claim.
 */
let ctx: TestContext
let server: TestServer | null = null

const watch = (s: TestServer, teamId: string): TeamEvent[] => {
  const seen: TeamEvent[] = []
  s.bus.subscribe({ teamId }, (event) => seen.push(event))
  return seen
}

beforeEach(async () => {
  ctx = await createTestContext()
  server = null
})

afterEach(async () => {
  server?.close()
  await ctx.drop()
})

describe('membership changes publish roster and planner', () => {
  test('a captain disabling a member publishes both; a member refusal publishes nothing', async () => {
    const captain = await createUser(ctx, { name: 'Captain' })
    const member = await createUser(ctx, { name: 'Member' })
    const slug = `m-${crypto.randomUUID().slice(0, 8)}`
    const teamId = await seedTeam(ctx, { createdBy: captain, slug, name: 'Team' })
    await addMembership(ctx, { teamId, userId: captain, role: 'captain' })
    await addMembership(ctx, { teamId, userId: member })
    const captainCookie = await createSessionCookie(ctx, captain)
    const memberCookie = await createSessionCookie(ctx, member)

    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, teamId)

    const refused = await built.call(`/api/teams/${slug}/members/${member}`, {
      method: 'PATCH',
      cookie: memberCookie,
      body: { status: 'disabled' },
    })
    expect(refused.status).toBe(403)
    expect(seen).toEqual([])

    const changed = await built.call(`/api/teams/${slug}/members/${member}`, {
      method: 'PATCH',
      cookie: captainCookie,
      body: { status: 'disabled' },
    })
    expect(changed.status).toBe(200)
    expect(seen).toEqual([
      { teamId, kind: 'roster' },
      { teamId, kind: 'planner' },
    ])
  })

  test('an invite claim publishes both; an unknown code publishes nothing', async () => {
    const captain = await createUser(ctx, { name: 'Captain' })
    const newcomer = await createUser(ctx, { name: 'Newcomer' })
    const slug = `c-${crypto.randomUUID().slice(0, 8)}`
    const teamId = await seedTeam(ctx, { createdBy: captain, slug, name: 'Team' })
    await addMembership(ctx, { teamId, userId: captain, role: 'captain' })
    const captainCookie = await createSessionCookie(ctx, captain)
    const newcomerCookie = await createSessionCookie(ctx, newcomer)

    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, teamId)

    const inviteRes = await built.call(`/api/teams/${slug}/invites`, {
      method: 'POST',
      cookie: captainCookie,
      body: {},
    })
    expect(inviteRes.status).toBe(200)
    const { code } = (await inviteRes.json()) as { code: string }

    const bad = await built.call('/api/invites/claim', {
      method: 'POST',
      cookie: newcomerCookie,
      body: { code: 'NOPE-NOT-A-CODE' },
    })
    expect(bad.status).toBe(404)
    expect(seen).toEqual([])

    const claimed = await built.call('/api/invites/claim', {
      method: 'POST',
      cookie: newcomerCookie,
      body: { code },
    })
    expect(claimed.status).toBe(200)
    expect(seen).toEqual([
      { teamId, kind: 'roster' },
      { teamId, kind: 'planner' },
    ])
  })
})
