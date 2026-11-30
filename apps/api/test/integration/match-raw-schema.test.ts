import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { createTestContext, type TestContext } from './helpers.ts'

/**
 * `match_raw` — the verbatim Riot payload kept beside the derived rows (match-history.md §5).
 *
 * Why the table exists at all: `match` and `match_participant` hold the fields we *read*, and the
 * research question ("what else was in that game?") must not be answered by a migration per field.
 * The payload is stored uninterpreted, so the invariants worth guarding are structural, not
 * semantic:
 *
 * - **one payload per game** — `matchId` is the primary key, so a second write is a conflict the
 *   writer can lean on exactly as `UNIQUE ("riotMatchId")` serves `match`;
 * - **a payload cannot outlive its game** — the FK cascades, because a raw row for a `match` row
 *   that no longer exists is an archive of a game nobody can see;
 * - **a payload cannot arrive for a game we did not store** — no FK means the raw store becomes a
 *   second, competing list of games;
 * - **`jsonb`, not text** — the whole point is that research reads `#>> '{info,...}'` in SQL
 *   instead of loading 10 000 blobs into Node;
 * - **`payloadVersion` defaults to 1** — a backfilled or newly written payload must be readable
 *   without the caller passing the version it was written under.
 *
 * Raw SQL on purpose, like `match-schema.test.ts`: a drizzle insert would refuse a null payload at
 * *compile* time, which proves the types, not the constraint.
 */
let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
})

afterAll(async () => {
  await ctx.drop()
})

/** Postgres' code, wherever the driver put it — drizzle keeps the pg error on `cause`. */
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

/** 23505 = unique violation, 23502 = not-null violation, 23503 = foreign key violation. */
const UNIQUE = '23505'
const NOT_NULL = '23502'
const FOREIGN_KEY = '23503'

/** The smallest payload that is still *shaped* like a match: the nesting is what has to survive. */
const payload = {
  metadata: { matchId: 'EUW1_7123456789', participants: ['puuid-a'] },
  info: {
    queueId: 440,
    participants: [
      {
        puuid: 'puuid-a',
        championId: 103,
        challenges: { abilityUses: 42 },
        perks: { styles: [{ style: 8000 }] },
        champLevel: 16,
      },
    ],
  },
}

async function insertMatch(riotMatchId: string): Promise<string> {
  const id = crypto.randomUUID()
  await ctx.db.execute(sql`
    insert into "match"
      ("id", "source", "riotMatchId", "platformId", "gameStartAt", "queueId", "gameType", "fetchedAt")
    values (${id}, 'riot', ${riotMatchId}, 'euw1', now(), 440, 'MATCHED_GAME', now())
  `)
  return id
}

describe('match_raw', () => {
  test('keeps the payload as queryable jsonb, nested fields included', async () => {
    const matchId = await insertMatch('EUW1_7000000001')

    await ctx.db.execute(sql`
      insert into match_raw ("matchId", "payload", "fetchedAt")
      values (${matchId}, ${sql`${JSON.stringify(payload)}::jsonb`}, now())
    `)

    const [row] = Array.from(
      await ctx.db.execute(sql`
        select
          pg_typeof("payload")::text as type,
          "payload" #>> '{info,participants,0,challenges,abilityUses}' as ability_uses,
          "payload" #>> '{info,queueId}' as queue_id,
          jsonb_array_length("payload" -> 'info' -> 'participants') as participants,
          "payloadVersion" as version
        from match_raw
        where "matchId" = ${matchId}
      `),
    ) as unknown as {
      type: string
      ability_uses: string
      queue_id: string
      participants: number
      version: number
    }[]

    expect(row?.type).toBe('jsonb')
    expect(row?.ability_uses).toBe('42')
    expect(row?.queue_id).toBe('440')
    expect(row?.participants).toBe(1)
    // the caller wrote no version; the column's default is what a future reader keys on
    expect(row?.version).toBe(1)
  })

  test('refuses a second payload for the same game', async () => {
    const matchId = await insertMatch('EUW1_7000000002')
    const row = sql`insert into match_raw ("matchId", "payload", "fetchedAt") values (${matchId}, '{}'::jsonb, now())`

    await ctx.db.execute(row)
    await expectCode(ctx.db.execute(row), UNIQUE)
  })

  test('refuses a payload for a game that is not stored', async () => {
    await expectCode(
      ctx.db.execute(sql`
        insert into match_raw ("matchId", "payload", "fetchedAt")
        values (${crypto.randomUUID()}, '{}'::jsonb, now())
      `),
      FOREIGN_KEY,
    )
  })

  test('refuses a payload-less row', async () => {
    const matchId = await insertMatch('EUW1_7000000003')

    await expectCode(
      ctx.db.execute(sql`
        insert into match_raw ("matchId", "payload", "fetchedAt")
        values (${matchId}, null, now())
      `),
      NOT_NULL,
    )
  })

  test('takes the payload with the game when the game is deleted', async () => {
    const matchId = await insertMatch('EUW1_7000000004')
    await ctx.db.execute(sql`
      insert into match_raw ("matchId", "payload", "fetchedAt")
      values (${matchId}, '{}'::jsonb, now())
    `)

    await ctx.db.execute(sql`delete from "match" where "id" = ${matchId}`)

    const [row] = Array.from(
      await ctx.db.execute(
        sql`select count(*)::int as rows from match_raw where "matchId" = ${matchId}`,
      ),
    ) as unknown as { rows: number }[]
    expect(row?.rows).toBe(0)
  })
})
