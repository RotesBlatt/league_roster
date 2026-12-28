import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Division, Tier } from '@lol/shared'
import { rankHistory, riotAccounts } from '../../src/db/schema.ts'
import {
  createSessionCookie,
  createTestApp,
  createTestContext,
  createUser,
  type TestContext,
  type TestServer,
} from './helpers.ts'

/**
 * `GET /api/me/riot-accounts/:id/rank-history` — the owner-only read behind the profile chart
 * (rank-history.md §4). Another player's id and an archived account both answer 404, so the
 * endpoint never confirms that an id exists to someone who may not see it.
 */
let ctx: TestContext
let server: TestServer
let call: TestServer['call']
let cookie: string
let otherCookie: string
let targetId: string
let noisyId: string
let emptyId: string
let archivedId: string
let theirsId: string

async function insertAccount(
  userId: string,
  values: Partial<typeof riotAccounts.$inferInsert> = {},
): Promise<string> {
  const id = crypto.randomUUID()
  await ctx.db.insert(riotAccounts).values({
    id,
    userId,
    gameName: `Name ${id.slice(0, 6)}`,
    tagLine: 'EUW',
    platform: 'euw1',
    puuid: `puuid-${id}`,
    createdAt: new Date(),
    ...values,
  })
  return id
}

async function insertHistory(
  accountId: string,
  rows: {
    queue: 'solo' | 'flex' | 'ranked5'
    tier: Tier | null
    division: Division | null
    lp: number | null
    recordedAt: Date
  }[],
): Promise<void> {
  await ctx.db.insert(rankHistory).values(
    rows.map((row) => ({
      id: crypto.randomUUID(),
      riotAccountId: accountId,
      ...row,
    })),
  )
}

const getHistory = (id: string, who = cookie) =>
  call(`/api/me/riot-accounts/${id}/rank-history`, who ? { cookie: who } : {})

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
  call = server.call

  const userId = await createUser(ctx, { name: 'Julius' })
  const otherUserId = await createUser(ctx, { name: 'Other' })
  cookie = await createSessionCookie(ctx, userId)
  otherCookie = await createSessionCookie(ctx, otherUserId)

  targetId = await insertAccount(userId)
  noisyId = await insertAccount(userId, { gameName: 'Noisy' })
  emptyId = await insertAccount(userId, { gameName: 'Empty' })
  archivedId = await insertAccount(userId, { gameName: 'Archived', archivedAt: new Date() })
  theirsId = await insertAccount(otherUserId, { gameName: 'Theirs' })

  await insertHistory(targetId, [
    {
      queue: 'solo',
      tier: 'GOLD',
      division: 'II',
      lp: 45,
      recordedAt: new Date('2026-12-01T12:00:00.000Z'),
    },
    {
      queue: 'flex',
      tier: 'MASTER',
      division: null,
      lp: 120,
      recordedAt: new Date('2026-12-02T12:00:00.000Z'),
    },
    {
      queue: 'solo',
      tier: 'PLATINUM',
      division: 'IV',
      lp: 20,
      recordedAt: new Date('2026-12-03T12:00:00.000Z'),
    },
    {
      queue: 'solo',
      tier: null,
      division: null,
      lp: null,
      recordedAt: new Date('2026-12-04T12:00:00.000Z'),
    },
  ])
  await insertHistory(noisyId, [
    {
      queue: 'solo',
      tier: 'IRON',
      division: 'IV',
      lp: 0,
      recordedAt: new Date('2026-12-05T12:00:00.000Z'),
    },
  ])
  await insertHistory(archivedId, [
    {
      queue: 'solo',
      tier: 'GOLD',
      division: 'II',
      lp: 45,
      recordedAt: new Date('2026-12-01T12:00:00.000Z'),
    },
  ])
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('GET /api/me/riot-accounts/:id/rank-history', () => {
  test('is closed to anonymous callers', async () => {
    expect((await getHistory(targetId, '')).status).toBe(401)
  })

  test('returns only the target account’s rows, newest first', async () => {
    const response = await getHistory(targetId)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      {
        queue: 'solo',
        tier: null,
        division: null,
        lp: null,
        recordedAt: new Date('2026-12-04T12:00:00.000Z').getTime(),
      },
      {
        queue: 'solo',
        tier: 'PLATINUM',
        division: 'IV',
        lp: 20,
        recordedAt: new Date('2026-12-03T12:00:00.000Z').getTime(),
      },
      {
        queue: 'flex',
        tier: 'MASTER',
        division: null,
        lp: 120,
        recordedAt: new Date('2026-12-02T12:00:00.000Z').getTime(),
      },
      {
        queue: 'solo',
        tier: 'GOLD',
        division: 'II',
        lp: 45,
        recordedAt: new Date('2026-12-01T12:00:00.000Z').getTime(),
      },
    ])
  })

  test('an account with no history returns an empty list, not a 404', async () => {
    const response = await getHistory(emptyId)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([])
  })

  test('another player’s account answers 404, never 403', async () => {
    expect((await getHistory(theirsId)).status).toBe(404)
    expect((await getHistory(targetId, otherCookie)).status).toBe(404)
  })

  test('an archived account answers 404 even to its owner', async () => {
    expect((await getHistory(archivedId)).status).toBe(404)
  })

  test('an id that never existed answers 404', async () => {
    expect((await getHistory(crypto.randomUUID())).status).toBe(404)
  })
})
