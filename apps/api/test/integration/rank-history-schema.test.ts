import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { createTestContext, createUser, type TestContext } from './helpers.ts'

/**
 * The rank-history schema, as the database itself enforces it (rank-history.md §2).
 *
 * History is change-only and kept forever, so the two things worth guarding are the queues/tier
 * vocabularies (a raw write must not invent one) and the nullable unranked state. The cascade is
 * what lets an account row disappear without orphaned history.
 */
let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
})

afterAll(async () => {
  await ctx.drop()
})

function pgCode(error: unknown): string | undefined {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string') return code
    current = (current as { cause?: unknown }).cause
  }
  return undefined
}

async function expectCode(run: PromiseLike<unknown>, code: string): Promise<void> {
  let actual: string | undefined
  try {
    await run
  } catch (error) {
    actual = pgCode(error)
  }
  expect(actual).toBe(code)
}

const CHECK = '23514'
const FOREIGN_KEY = '23503'

async function seedAccount(): Promise<string> {
  const userId = await createUser(ctx)
  const id = crypto.randomUUID()
  await ctx.db.execute(sql`
    insert into riot_account
      ("id", "userId", "gameName", "tagLine", "platform", "puuid", "createdAt")
    values (${id}, ${userId}, 'Hide on bush', 'EUW', 'euw1', ${`puuid-${id}`}, now())
  `)
  return id
}

async function insertHistory(
  accountId: string,
  input: { queue?: string; tier?: string | null; division?: string | null; lp?: number | null },
): Promise<void> {
  await ctx.db.execute(sql`
    insert into rank_history
      ("id", "riotAccountId", "queue", "tier", "division", "lp", "recordedAt")
    values (
      ${crypto.randomUUID()}, ${accountId}, ${input.queue ?? 'solo'},
      ${input.tier ?? null}, ${input.division ?? null}, ${input.lp ?? null}, now()
    )
  `)
}

describe('rank_history rows', () => {
  test('a ranked row and an unranked row (all rank fields null) are both valid', async () => {
    const accountId = await seedAccount()

    await insertHistory(accountId, { tier: 'GOLD', division: 'II', lp: 45 })
    await insertHistory(accountId, { queue: 'flex' })

    const rows = [
      ...(await ctx.db.execute<{ queue: string }>(sql`
        select queue from rank_history where "riotAccountId" = ${accountId} order by queue
      `)),
    ]
    expect(rows.map((row) => row.queue)).toEqual(['flex', 'solo'])
  })

  test('the queue vocabulary is closed', async () => {
    const accountId = await seedAccount()
    await expectCode(insertHistory(accountId, { queue: 'arena' }), CHECK)
  })

  test('tier and division vocabularies are closed', async () => {
    const accountId = await seedAccount()
    await expectCode(insertHistory(accountId, { tier: 'WOOD', division: 'II' }), CHECK)
    await expectCode(insertHistory(accountId, { tier: 'GOLD', division: 'V' }), CHECK)
  })

  test('the account must exist', async () => {
    await expectCode(insertHistory(crypto.randomUUID(), { tier: 'IRON' }), FOREIGN_KEY)
  })

  test('deleting an account cascades to its history', async () => {
    const accountId = await seedAccount()
    await insertHistory(accountId, { tier: 'IRON', division: 'IV', lp: 0 })

    await ctx.db.execute(sql`delete from riot_account where id = ${accountId}`)

    const rows = [
      ...(await ctx.db.execute<{ count: number }>(sql`
        select count(*)::int as count from rank_history where "riotAccountId" = ${accountId}
      `)),
    ]
    expect(rows[0]?.count).toBe(0)
  })

  test('there is an index on (riotAccountId, queue, recordedAt desc)', async () => {
    const rows = [
      ...(await ctx.db.execute<{ indexdef: string }>(sql`
        select indexdef from pg_indexes
        where tablename = 'rank_history'
          and indexname = 'rank_history_riotAccountId_queue_recordedAt_idx'
      `)),
    ]
    expect(rows).toHaveLength(1)
    expect(rows[0]?.indexdef).toContain('"riotAccountId"')
    expect(rows[0]?.indexdef).toContain('queue')
    expect(rows[0]?.indexdef).toContain('"recordedAt" DESC NULLS LAST')
  })
})
