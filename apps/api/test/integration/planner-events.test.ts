import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { addDays, resolveWindowStart } from '../../src/planner/week.ts'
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
 * Planner writes publish `planner` (realtime.md §12 extension): a week save, the captain's window
 * moves, no-practice and unlock. The personal standing-times template publishes nothing, because
 * nobody else can read it.
 */
let ctx: TestContext
let server: TestServer | null = null

const thisWeek = () => resolveWindowStart(new Date(), { floor: null, timezone: 'Europe/Berlin' })
const lastWeek = () => addDays(thisWeek(), -7)
const tuesdayEvening = [{ dayOfWeek: 1, intervals: [{ start: 1200, end: 1380 }] }]

const watch = (s: TestServer, teamId: string): TeamEvent[] => {
  const seen: TeamEvent[] = []
  s.bus.subscribe({ teamId }, (event) => seen.push(event))
  return seen
}

type Fixture = {
  teamId: string
  slug: string
  memberCookie: string
  captainCookie: string
}

async function seed(): Promise<Fixture> {
  const captain = await createUser(ctx, { name: 'Captain' })
  const member = await createUser(ctx, { name: 'Member' })
  const slug = `p-${crypto.randomUUID().slice(0, 8)}`
  const teamId = await seedTeam(ctx, { createdBy: captain, slug, name: 'Team' })
  await addMembership(ctx, { teamId, userId: captain, role: 'captain' })
  await addMembership(ctx, { teamId, userId: member })

  return {
    teamId,
    slug,
    memberCookie: await createSessionCookie(ctx, member),
    captainCookie: await createSessionCookie(ctx, captain),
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

describe('planner writes publish planner', () => {
  test('saving a week publishes; invalid availability publishes nothing', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const ok = await built.call(`/api/teams/${fx.slug}/planner/${thisWeek()}`, {
      method: 'PUT',
      cookie: fx.memberCookie,
      body: { days: tuesdayEvening },
    })
    expect(ok.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'planner' }])

    seen.length = 0
    const invalid = await built.call(`/api/teams/${fx.slug}/planner/${thisWeek()}`, {
      method: 'PUT',
      cookie: fx.memberCookie,
      body: { days: [{ dayOfWeek: 1, intervals: [{ start: 2000, end: 100 }] }] },
    })
    expect(invalid.status).toBe(422)
    expect(seen).toEqual([])
  })

  test('skip and reset publish; a member refusal publishes nothing', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const refused = await built.call(`/api/teams/${fx.slug}/planner/skip`, {
      method: 'POST',
      cookie: fx.memberCookie,
      body: { weeks: 1 },
    })
    expect(refused.status).toBe(403)
    expect(seen).toEqual([])

    const skip = await built.call(`/api/teams/${fx.slug}/planner/skip`, {
      method: 'POST',
      cookie: fx.captainCookie,
      body: { weeks: 1 },
    })
    expect(skip.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'planner' }])

    seen.length = 0
    const reset = await built.call(`/api/teams/${fx.slug}/planner/reset`, {
      method: 'POST',
      cookie: fx.captainCookie,
    })
    expect(reset.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'planner' }])
  })

  test('no-practice and unlock publish', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const noPractice = await built.call(`/api/teams/${fx.slug}/planner/${thisWeek()}/no-practice`, {
      method: 'POST',
      cookie: fx.captainCookie,
      body: { noPractice: true },
    })
    expect(noPractice.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'planner' }])

    seen.length = 0
    const unlock = await built.call(`/api/teams/${fx.slug}/planner/${lastWeek()}/unlock`, {
      method: 'POST',
      cookie: fx.captainCookie,
      body: { unlocked: true },
    })
    expect(unlock.status).toBe(200)
    expect(seen).toEqual([{ teamId: fx.teamId, kind: 'planner' }])
  })

  test('saving the personal standing-times template publishes nothing', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seen = watch(built, fx.teamId)

    const template = await built.call(`/api/teams/${fx.slug}/planner/template`, {
      method: 'PUT',
      cookie: fx.memberCookie,
      body: { days: tuesdayEvening },
    })
    expect(template.status).toBe(200)
    expect(seen).toEqual([])
  })
})
