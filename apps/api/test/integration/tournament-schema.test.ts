import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import type { Db } from '../../src/db/index.ts'
import { createTestContext, createUser, seedTeam, type TestContext } from './helpers.ts'

/**
 * The tournament schema (match-history.md §4.7, §5), as Postgres enforces it.
 *
 * What the tables must guarantee before any client exists:
 *
 * - **the code is the only way back to the games**, so `tournament_code` is keyed by Riot's string
 *   and two tournaments cannot claim the same code;
 * - **membership is a fact with one row per `(tournament, match)`** — the PK is the idempotency of
 *   the whole ingest path, the same job `UNIQUE (riotMatchId)` does for matches;
 * - **the label is one of three** (`kind`), guarded by a CHECK so a raw insert cannot invent one;
 * - **deleting a tournament must not delete a match** — a game belongs to Riot, not to our bookkeeping
 *   (§5.2). Losing the bookkeeping may lose the *link*, never the game.
 *
 * Raw SQL on purpose: a drizzle insert would reject a bad `kind` at compile time, which proves the
 * types work rather than the constraint.
 */

let ctx: TestContext
let db: Db
let teamId: string
let userId: string

beforeAll(async () => {
  ctx = await createTestContext()
  db = ctx.db
  userId = await createUser(ctx, { name: 'Tournament Owner' })
  teamId = await seedTeam(ctx, { createdBy: userId })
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

/** A match to link, created by raw SQL so this file depends on nothing but the schema. */
async function seedMatch(riotMatchId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.execute(
    sql`insert into "match" (id, source, "riotMatchId", "gameStartAt") values (${id}, 'riot', ${riotMatchId}, now())`,
  )
  return id
}

/** (providerId, riotTournamentId) is unique, so each seeded tournament needs its own pair. */
let seeded = 0

async function seedTournament(id = crypto.randomUUID()): Promise<string> {
  seeded += 1
  await db.execute(sql`
    insert into "tournament" (id, "teamId", "providerId", "riotTournamentId", name, "platformId", kind, "createdBy", "createdAt")
    values (${id}, ${teamId}, ${seeded}, ${seeded}, 'Prime League', 'euw1', 'tournament', ${userId}, now())
  `)
  return id
}

describe('tournament', () => {
  test('kind is one of the three words we can act on', async () => {
    // 'practice' is a code block's label, not a game's; 'ranked' is not a tournament at all
    const error = await db
      .execute(sql`
        insert into "tournament" (id, "teamId", "providerId", "riotTournamentId", name, "platformId", kind, "createdAt")
        values (${crypto.randomUUID()}, ${teamId}, 1, 2, 'x', 'euw1', 'ranked', now())
      `)
      .catch((caught: unknown) => caught)

    expect(pgCode(error)).toBe('23514')
  })

  test('a tournament belongs to a team — the label is that team’s decision', async () => {
    const id = await seedTournament()
    expect(id).toBeTruthy()
  })

  test('a code the league handed out has no Riot ids — and is still storable (§10.12)', async () => {
    // the useful half of §4.7 is *ingesting* somebody else's code: we never created its provider or
    // tournament, so those columns must be allowed to be empty
    const insert = (providerId: number | null) =>
      db.execute(sql`
        insert into "tournament" (id, "teamId", "providerId", "riotTournamentId", name, "platformId", kind, "createdAt")
        values (${crypto.randomUUID()}, ${teamId}, ${providerId}, ${providerId}, 'League code', 'euw1', 'tournament', now())
      `)

    await insert(null)
    await insert(null)

    const rows = await db.execute(
      sql`select 1 from "tournament" where "providerId" is null and "teamId" = ${teamId}`,
    )
    // two unknown tournaments coexist: a partial unique index must not collapse NULLs together
    expect(rows.length).toBe(2)
  })

  test('(providerId, riotTournamentId) still identifies a tournament *we* minted', async () => {
    const tournamentId = await seedTournament()
    const providerId = seeded

    const error = await db
      .execute(sql`
        insert into "tournament" (id, "teamId", "providerId", "riotTournamentId", name, "platformId", kind, "createdAt")
        values (${crypto.randomUUID()}, ${teamId}, ${providerId}, ${providerId}, 'dupe', 'euw1', 'scrim', now())
      `)
      .catch((caught: unknown) => caught)

    expect(tournamentId).toBeTruthy()
    expect(pgCode(error)).toBe('23505')
  })
})

describe('tournament_code', () => {
  test('the code is Riot’s string and it is the primary key', async () => {
    const tournamentId = await seedTournament()
    const insert = (tournamentId: string, code: string) =>
      db.execute(sql`
        insert into "tournament_code" (code, "tournamentId", "platformId")
        values (${code}, ${tournamentId}, 'euw1')
      `)

    await insert(tournamentId, 'EUW1-CODE-A')

    // the same code cannot be claimed twice, by anyone
    const other = await seedTournament()
    const error = await insert(other, 'EUW1-CODE-A').catch((caught: unknown) => caught)

    expect(pgCode(error)).toBe('23505')
  })

  test('a code needs a tournament — an orphan code has no kind to inherit', async () => {
    const error = await db
      .execute(sql`
        insert into "tournament_code" (code, "tournamentId", "platformId")
        values ('EUW1-ORPHAN', ${crypto.randomUUID()}, 'euw1')
      `)
      .catch((caught: unknown) => caught)

    expect(pgCode(error)).toBe('23503')
  })
})

describe('tournament_game', () => {
  async function seedCode(tournamentId: string, code: string): Promise<void> {
    await db.execute(sql`
      insert into "tournament_code" (code, "tournamentId", "platformId")
      values (${code}, ${tournamentId}, 'euw1')
    `)
  }

  test('one row per (tournament, match) — the ingest path’s idempotency', async () => {
    const tournamentId = await seedTournament()
    await seedCode(tournamentId, 'EUW1-DUP')
    const matchId = await seedMatch('EUW1_7123456789')

    const link = () =>
      db.execute(sql`
        insert into "tournament_game" ("tournamentId", "matchId", "tournamentCode")
        values (${tournamentId}, ${matchId}, 'EUW1-DUP')
      `)

    await link()
    const error = await link().catch((caught: unknown) => caught)

    expect(pgCode(error)).toBe('23505')
  })

  test('deleting the tournament removes the link but never the match', async () => {
    const tournamentId = await seedTournament()
    await seedCode(tournamentId, 'EUW1-KEEP')
    const matchId = await seedMatch('EUW1_7000000001')
    await db.execute(sql`
      insert into "tournament_game" ("tournamentId", "matchId", "tournamentCode")
      values (${tournamentId}, ${matchId}, 'EUW1-KEEP')
    `)

    await db.execute(sql`delete from "tournament" where id = ${tournamentId}`)

    const links = await db.execute(
      sql`select 1 from "tournament_game" where "tournamentId" = ${tournamentId}`,
    )
    const matches = await db.execute(sql`select 1 from "match" where id = ${matchId}`)

    expect(links.length).toBe(0)
    // the game belongs to Riot, not to our bookkeeping (§5.2)
    expect(matches.length).toBe(1)
  })
})
