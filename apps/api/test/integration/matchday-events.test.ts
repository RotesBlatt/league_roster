import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { enemyPlayers, matchdays, matchGames } from '../../src/db/schema.ts'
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
 * Matchday writes publish a `matchdays` hint (realtime.md §12): create, edit, delete, game rows,
 * enemy import/roles and the opponent note. A refused write publishes nothing.
 */
let ctx: TestContext
let server: TestServer
let teamId: string
let slug: string
let cookie: string

const watch = (): TeamEvent[] => {
  const seen: TeamEvent[] = []
  server.bus.subscribe({ teamId }, (event) => seen.push(event))
  return seen
}

const create = (overrides: Record<string, unknown> = {}) =>
  server.call(`/api/teams/${slug}/matchdays`, {
    method: 'POST',
    cookie,
    body: {
      opponentName: 'Anes',
      type: 'scrim',
      playDate: '2026-12-01',
      startMinute: 19 * 60,
      bestOf: 1,
      ...overrides,
    },
  })

async function newMatchday(): Promise<string> {
  const res = await create()
  expect(res.status).toBe(201)
  return ((await res.json()) as { matchdayId: string }).matchdayId
}

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
  const userId = await createUser(ctx, { name: 'Member' })
  slug = 'alpha'
  teamId = await seedTeam(ctx, { createdBy: userId, slug, name: 'Alpha' })
  await addMembership(ctx, { teamId, userId })
  cookie = await createSessionCookie(ctx, userId)
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('matchday writes publish matchdays', () => {
  test('creating publishes once', async () => {
    const seen = watch()
    await newMatchday()
    expect(seen).toEqual([{ teamId, kind: 'matchdays' }])
  })

  test('editing and deleting publish; a refused delete publishes nothing', async () => {
    const id = await newMatchday()
    const seen = watch()

    const edit = await server.call(`/api/teams/${slug}/matchdays/${id}`, {
      method: 'PATCH',
      cookie,
      body: { note: 'edited' },
    })
    expect(edit.status).toBe(200)
    expect(seen).toHaveLength(1)

    const del = await server.call(`/api/teams/${slug}/matchdays/${id}`, {
      method: 'DELETE',
      cookie,
    })
    expect(del.status).toBe(200)
    expect(seen).toHaveLength(2)

    const again = await server.call(`/api/teams/${slug}/matchdays/${id}`, {
      method: 'DELETE',
      cookie,
    })
    expect(again.status).toBe(404)
    expect(seen).toHaveLength(2)
  })

  test('game edits and added rows publish; an invalid edit does not', async () => {
    const id = await newMatchday()
    const [game] = await ctx.db.select().from(matchGames).where(eq(matchGames.matchId, id))
    const seen = watch()

    const record = await server.call(`/api/teams/${slug}/matchdays/${id}/games/${game!.id}`, {
      method: 'PATCH',
      cookie,
      body: { result: 'win' },
    })
    expect(record.status).toBe(200)
    expect(seen).toHaveLength(1)

    const add = await server.call(`/api/teams/${slug}/matchdays/${id}/games`, {
      method: 'POST',
      cookie,
      body: { idx: 9 },
    })
    expect(add.status).toBe(201)
    expect(seen).toHaveLength(2)

    const invalid = await server.call(`/api/teams/${slug}/matchdays/${id}/games/${game!.id}`, {
      method: 'PATCH',
      cookie,
      body: { result: 'not-a-result' },
    })
    expect(invalid.status).toBe(400)
    expect(seen).toHaveLength(2)
  })

  test('enemy import and role assignment publish', async () => {
    const id = await newMatchday()
    const seen = watch()

    const imported = await server.call(`/api/teams/${slug}/matchdays/${id}/enemy-players/import`, {
      method: 'POST',
      cookie,
      body: { accounts: 'Foe One#EUW' },
    })
    expect(imported.status).toBe(200)
    expect(seen).toHaveLength(1)

    const [player] = await ctx.db.select().from(enemyPlayers).where(eq(enemyPlayers.matchId, id))

    const role = await server.call(
      `/api/teams/${slug}/matchdays/${id}/enemy-players/${player!.id}`,
      { method: 'PATCH', cookie, body: { position: 'MID' } },
    )
    expect(role.status).toBe(200)
    expect(seen).toHaveLength(2)
  })

  test('changing the opponent note publishes, because matchday detail shows it', async () => {
    const id = await newMatchday()
    const [row] = await ctx.db.select().from(matchdays).where(eq(matchdays.id, id))
    const seen = watch()

    const note = await server.call(`/api/teams/${slug}/opponents/${row!.opponentId}`, {
      method: 'PATCH',
      cookie,
      body: { note: 'they play through bot' },
    })
    expect(note.status).toBe(200)
    expect(seen).toEqual([{ teamId, kind: 'matchdays' }])
  })
})
