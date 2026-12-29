import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { TeamEvent } from '../../src/realtime/bus.ts'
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
 * Roster-visible player writes publish `roster` (realtime.md §12 extension): saving your profile
 * and adding, changing the main of, or removing a Riot account. A player in several teams reaches
 * every active one, and a disabled membership is not told.
 */
let ctx: TestContext
let server: TestServer | null = null

const watch = (s: TestServer, teamId: string): TeamEvent[] => {
  const seen: TeamEvent[] = []
  s.bus.subscribe({ teamId }, (event) => seen.push(event))
  return seen
}

type Fixture = {
  userId: string
  cookie: string
  activeA: string
  activeB: string
  disabled: string
}

async function seed(): Promise<Fixture> {
  const userId = await createUser(ctx, { name: 'Player' })
  const slug = crypto.randomUUID().slice(0, 8)
  const activeA = await seedTeam(ctx, { createdBy: userId, slug: `a-${slug}` })
  const activeB = await seedTeam(ctx, { createdBy: userId, slug: `b-${slug}` })
  const disabled = await seedTeam(ctx, { createdBy: userId, slug: `d-${slug}` })
  await addMembership(ctx, { teamId: activeA, userId })
  await addMembership(ctx, { teamId: activeB, userId })
  await addMembership(ctx, { teamId: disabled, userId, status: 'disabled' })

  return {
    userId,
    cookie: await createSessionCookie(ctx, userId),
    activeA,
    activeB,
    disabled,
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

describe('profile and account writes publish roster', () => {
  test('a profile save reaches every active team and not a disabled one; an invalid save is silent', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seenA = watch(built, fx.activeA)
    const seenB = watch(built, fx.activeB)
    const seenDisabled = watch(built, fx.disabled)

    const saved = await built.call('/api/me/profile', {
      method: 'PUT',
      cookie: fx.cookie,
      body: { displayName: 'Player One', preferredRole: 'MID' },
    })
    expect(saved.status).toBe(200)
    expect(seenA).toEqual([{ teamId: fx.activeA, kind: 'roster' }])
    expect(seenB).toEqual([{ teamId: fx.activeB, kind: 'roster' }])
    expect(seenDisabled).toEqual([])

    seenA.length = 0
    seenB.length = 0
    const invalid = await built.call('/api/me/profile', {
      method: 'PUT',
      cookie: fx.cookie,
      body: { displayName: '', preferredRole: 'NOPE' },
    })
    expect(invalid.status).toBe(422)
    expect(seenA).toEqual([])
    expect(seenB).toEqual([])
  })

  test('adding, switching main and removing a Riot account publish roster', async () => {
    const fx = await seed()
    const built = createTestApp(ctx, {
      riot: createFakeRiotClient({
        account: 'echo',
        summoner: { body: { summonerLevel: 100, profileIconId: 1 } },
        league: { body: [] },
      }),
    })
    server = built
    const seenA = watch(built, fx.activeA)
    const seenB = watch(built, fx.activeB)
    const seenDisabled = watch(built, fx.disabled)

    const add = (gameName: string) =>
      built.call('/api/me/riot-accounts', {
        method: 'POST',
        cookie: fx.cookie,
        body: { gameName, tagLine: 'EUW' },
      })

    const first = await add('First')
    expect(first.status).toBe(200)
    expect(seenA).toEqual([{ teamId: fx.activeA, kind: 'roster' }])
    expect(seenB).toEqual([{ teamId: fx.activeB, kind: 'roster' }])
    expect(seenDisabled).toEqual([])

    const { id: firstId } = (await first.json()) as { id: string }
    seenA.length = 0
    seenB.length = 0

    const second = await add('Second')
    expect(second.status).toBe(200)
    const { id: secondId } = (await second.json()) as { id: string }
    expect(seenA).toEqual([{ teamId: fx.activeA, kind: 'roster' }])

    seenA.length = 0
    const setMain = await built.call(`/api/me/riot-accounts/${secondId}/main`, {
      method: 'PUT',
      cookie: fx.cookie,
    })
    expect(setMain.status).toBe(200)
    expect(seenA).toEqual([{ teamId: fx.activeA, kind: 'roster' }])

    seenA.length = 0
    const alreadyMain = await built.call(`/api/me/riot-accounts/${secondId}/main`, {
      method: 'PUT',
      cookie: fx.cookie,
    })
    expect(alreadyMain.status).toBe(200)
    expect(seenA).toEqual([])

    seenA.length = 0
    const removed = await built.call(`/api/me/riot-accounts/${firstId}`, {
      method: 'DELETE',
      cookie: fx.cookie,
    })
    expect(removed.status).toBe(200)
    expect(seenA).toEqual([{ teamId: fx.activeA, kind: 'roster' }])
  })

  test('a refused account write publishes nothing', async () => {
    const fx = await seed()
    const built = createTestApp(ctx)
    server = built
    const seenA = watch(built, fx.activeA)

    const missing = await built.call('/api/me/riot-accounts/nope/main', {
      method: 'PUT',
      cookie: fx.cookie,
    })
    expect(missing.status).toBe(404)
    expect(seenA).toEqual([])
  })
})
