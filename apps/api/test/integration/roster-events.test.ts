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
 * Roster entry writes publish `roster` (realtime.md §12 extension): add, update and remove. A
 * refusal publishes nothing.
 */
let ctx: TestContext
let server: TestServer | null = null

const watch = (s: TestServer, teamId: string): TeamEvent[] => {
  const seen: TeamEvent[] = []
  s.bus.subscribe({ teamId }, (event) => seen.push(event))
  return seen
}

type Fixture = {
  teamId: string
  slug: string
  memberId: string
  captainCookie: string
  memberCookie: string
}

async function seed(): Promise<Fixture> {
  const captain = await createUser(ctx, { name: 'Captain' })
  const member = await createUser(ctx, { name: 'Member' })
  const slug = `r-${crypto.randomUUID().slice(0, 8)}`
  const teamId = await seedTeam(ctx, { createdBy: captain, slug, name: 'Team' })
  await addMembership(ctx, { teamId, userId: captain, role: 'captain' })
  await addMembership(ctx, { teamId, userId: member })

  return {
    teamId,
    slug,
    memberId: member,
    captainCookie: await createSessionCookie(ctx, captain),
    memberCookie: await createSessionCookie(ctx, member),
  }
}

beforeEach(async () => {
  ctx = await createTestContext()
  server = null
})

afterEach(async () => {
  server?.close()
  await ctx.drop()
})

describe('roster writes publish roster', () => {
  test('adding, updating and removing an entry publish; refusals publish nothing', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const refusedAdd = await built.call(`/api/teams/${fx.slug}/roster`, {
      method: 'POST',
      cookie: fx.memberCookie,
      body: { userId: fx.memberId },
    })
    expect(refusedAdd.status).toBe(403)
    expect(seen).toEqual([])

    const added = await built.call(`/api/teams/${fx.slug}/roster`, {
      method: 'POST',
      cookie: fx.captainCookie,
      body: { userId: fx.memberId },
    })
    expect(added.status).toBe(200)
    const { id } = (await added.json()) as { id: string }
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'roster' }])

    seen.length = 0
    const duplicate = await built.call(`/api/teams/${fx.slug}/roster`, {
      method: 'POST',
      cookie: fx.captainCookie,
      body: { userId: fx.memberId },
    })
    expect(duplicate.status).toBe(409)
    expect(seen).toEqual([])

    const updated = await built.call(`/api/teams/${fx.slug}/roster/${id}`, {
      method: 'PATCH',
      cookie: fx.captainCookie,
      body: { note: 'plays mid' },
    })
    expect(updated.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'roster' }])

    seen.length = 0
    const removed = await built.call(`/api/teams/${fx.slug}/roster/${id}`, {
      method: 'DELETE',
      cookie: fx.captainCookie,
    })
    expect(removed.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'roster' }])

    seen.length = 0
    const missing = await built.call(`/api/teams/${fx.slug}/roster/${id}`, {
      method: 'DELETE',
      cookie: fx.captainCookie,
    })
    expect(missing.status).toBe(404)
    expect(seen).toEqual([])
  })
})
