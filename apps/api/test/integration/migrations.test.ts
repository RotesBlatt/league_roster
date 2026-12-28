import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import type { Db } from '../../src/db/index.ts'
import { matchdays, opponents, teams, user } from '../../src/db/schema.ts'
import { uniqueViolation } from '../../src/lib/pg-errors.ts'
import { createTestContext, migrateTo, migrationsFolder } from './helpers.ts'

/**
 * A migration runs against state we do not own: tables that already hold live rows.
 * "It migrated a fresh database" is not evidence — a fresh database is the one case
 * production never is (docs/ideas/done/migration-safety.md).
 *
 * For every step, the prefix is applied, one row is put into *every* table that exists
 * at that point, and the remaining migrations run. Any new NOT NULL column, unique
 * index or foreign key that cannot cope with rows fails here, not in prod.
 *
 * 0001/0002 predate this harness and are known not to replay against rows, so the first
 * tested step is the one after them. Every migration added from 0003 on is covered
 * automatically — no list to maintain.
 */
const FIRST_SEEDED_STEP = 3

type Column = {
  table_name: string
  column_name: string
  data_type: string
  is_identity: string
  is_generated: string
}

type SeededRow = { table: string; key: { column: string; value: string }[] }

const tableRef = (table: string) => sql`${sql.identifier('public')}.${sql.identifier(table)}`

/**
 * Values a generic row cannot invent: `availability_minutes_check` spans two columns, so a row of
 * zeroes violates it and the replay test would fail for a reason that has nothing to do with the
 * migration under review. Keyed `table.column`; the "row seeder itself" test below fails loudly
 * the day a new CHECK needs an entry here.
 */
const SEED_OVERRIDES: Record<string, unknown> = {
  'availability.startMinute': 540,
  'availability.endMinute': 720,
  'availability_template.startMinute': 540,
  'availability_template.endMinute': 720,
  // the enum CHECKs of 0015 (quick-wins.md D1): the generic 'seed' literal is not a member of any
  // of these vocabularies, so a row seeded before the migration would fail it. Any legal value
  // will do — these are fixtures, not policy — and the "row seeder itself" test below is what
  // fails the day one of them stops being legal.
  // and this one is not a CHECK at all: migration 0006 *lifts* `player.role` into
  // `profile.preferredRole` and `roster_entry.roleOverride`, so a seeded player is how the bad
  // value reached those columns in the first place. Without this the backfill writes 'seed' and
  // 0015 then refuses the row it inherited.
  'player.role': 'MID',
  'membership.role': 'member',
  'membership.status': 'active',
  'profile.preferredRole': 'MID',
  'roster_entry.roleOverride': 'MID',
  'riot_account.soloTier': 'GOLD',
  'riot_account.soloDivision': 'I',
  'riot_account.flexTier': 'GOLD',
  'riot_account.flexDivision': 'I',
  'riot_account.ranked5Tier': 'GOLD',
  'riot_account.ranked5Division': 'I',
  // pool_entry.kind, added by 0016 (champion-pools.md): same reason as the 0015 vocabularies — the
  // generic 'seed' literal is not one of the three kinds.
  'pool_entry.kind': 'main',
  // 0032 (rank-history.md §2): the seeder writes 'seed' into every non-null column, and the
  // queue/tier/division CHECKs name closed vocabularies.
  'rank_history.queue': 'solo',
  'rank_history.tier': 'GOLD',
  'rank_history.division': 'II',
  // 0018 (match-history.md): the seeder writes 'seed'/0 into every writable column, including the
  // nullable ones, so each vocabulary guarded by a CHECK needs a legal literal here. `match.source =
  // 'manual'` is also what satisfies `match_riot_id_check` (a 'riot' row would need a real id), and
  // the participant's slot is 1 because `between 1 and 10` refuses the generic 0.
  'match.source': 'manual',
  'match_participant.side': 100,
  'match_participant.slot': 1,
  'match_annotation.taggedKind': 'scrim',
  // 0022 (match-history.md §4.7): the same reason again — 'seed' is not one of the three labels a
  // tournament can carry. The generic literal satisfies the other two new tables, whose foreign keys
  // the seeder disables anyway.
  'tournament.kind': 'tournament',
  // 0028 (matchdays.md §3): the same reason again — 'seed' is not a member of any of the new
  // vocabularies, and `bestOf`'s CHECK is a closed set of series lengths, so the generic 0 fails it.
  'matchday.type': 'scrim',
  'matchday.status': 'scheduled',
  'matchday.bestOf': 3,
  'match_game.result': 'win',
  'match_game.side': 'blue',
  'match_game.resultSource': 'manual',
  'enemy_player.position': 'MID',
  'enemy_player.kind': 'player',
  // 0025 (match-history.md §4.5): `match_backfill.games` is a closed set of presets — the generic 0
  // is not one of them, and picking 20 is the honest fixture: the smallest run a captain can ask for.
  'match_backfill.games': 20,
}

/**
 * A value that satisfies any column type in this schema. Passed as a parameter, so
 * Postgres casts it to the column it lands in.
 */
function seedValue(dataType: string): unknown {
  switch (dataType) {
    case 'boolean':
      return false
    case 'smallint':
    case 'integer':
    case 'bigint':
    case 'numeric':
    case 'real':
    case 'double precision':
      return 0
    case 'uuid':
      return '00000000-0000-0000-0000-000000000000'
    case 'json':
    case 'jsonb':
    // An empty array is the same literal for every element type and needs no element cast
    // (`champion.positions` is where this first bit). A CHECK that spans an array column is
    // what SEED_OVERRIDES is for, not this.
    case 'ARRAY':
      return '{}'
    case 'date':
    case 'timestamp with time zone':
    case 'timestamp without time zone':
      return new Date().toISOString()
    default:
      return 'seed'
  }
}

/** Puts one row in every public table, without needing a fixture per migration. */
async function seedEveryTable(db: Db): Promise<SeededRow[]> {
  const columns = Array.from(
    await db.execute(sql`
      select table_name, column_name, data_type, is_identity, is_generated
      from information_schema.columns
      where table_schema = 'public'
      order by table_name, ordinal_position
    `),
  ) as unknown as Column[]

  const tables = new Map<string, Column[]>()
  for (const column of columns) {
    tables.set(column.table_name, [...(tables.get(column.table_name) ?? []), column])
  }

  // a seeded row may point at a table seeded later; foreign keys must not care
  for (const table of tables.keys()) {
    await db.execute(sql`ALTER TABLE ${tableRef(table)} DISABLE TRIGGER ALL`)
  }

  for (const [table, tableColumns] of tables) {
    const writable = tableColumns.filter(
      (column) => column.is_identity !== 'YES' && column.is_generated !== 'YES',
    )
    const names = sql.join(
      writable.map((column) => sql.identifier(column.column_name)),
      sql`, `,
    )
    const values = sql.join(
      writable.map(
        (column) =>
          sql`${SEED_OVERRIDES[`${table}.${column.column_name}`] ?? seedValue(column.data_type)}`,
      ),
      sql`, `,
    )
    await db.execute(sql`INSERT INTO ${tableRef(table)} (${names}) VALUES (${values})`)
  }

  for (const table of tables.keys()) {
    await db.execute(sql`ALTER TABLE ${tableRef(table)} ENABLE TRIGGER ALL`)
  }

  return seededRows(db)
}

/** The primary key of the one seeded row per table, used to prove it is still there. */
async function seededRows(db: Db): Promise<SeededRow[]> {
  const keys = Array.from(
    await db.execute(sql`
      select tc.table_name, kcu.column_name
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu
        on kcu.constraint_name = tc.constraint_name
        and kcu.table_schema = tc.table_schema
      where tc.table_schema = 'public' and tc.constraint_type = 'PRIMARY KEY'
      order by tc.table_name, kcu.ordinal_position
    `),
  ) as unknown as { table_name: string; column_name: string }[]

  const byTable = new Map<string, string[]>()
  for (const { table_name, column_name } of keys) {
    byTable.set(table_name, [...(byTable.get(table_name) ?? []), column_name])
  }

  const seeded: SeededRow[] = []
  for (const [table, columns] of byTable) {
    const selection = sql.join(
      columns.map((column) => sql.identifier(column)),
      sql`, `,
    )
    const [row] = Array.from(
      await db.execute(sql`SELECT ${selection} FROM ${tableRef(table)}`),
    ) as unknown as Record<string, unknown>[]
    if (!row) continue
    seeded.push({ table, key: columns.map((column) => ({ column, value: String(row[column]) })) })
  }
  return seeded
}

async function expectRowsSurvive(db: Db, seeded: SeededRow[]): Promise<void> {
  for (const { table, key } of seeded) {
    const [presence] = Array.from(
      await db.execute(sql`select to_regclass(${`public.${table}`}) is not null as present`),
    ) as unknown as { present: boolean }[]
    // a dropped table is a decision the static test already forces into an allowlist
    if (!presence?.present) continue

    const condition = sql.join(
      key.map(({ column, value }) => sql`${sql.identifier(column)}::text = ${value}`),
      sql` and `,
    )
    const [found] = Array.from(
      await db.execute(
        sql`select count(*)::int as rows from ${tableRef(table)} where ${condition}`,
      ),
    ) as unknown as { rows: number }[]
    expect(found?.rows ?? 0, `${table} lost the row it had before the migration`).toBeGreaterThan(0)
  }
}

const migrations = readMigrationFiles({ migrationsFolder })
const journal = JSON.parse(readFileSync(join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as {
  entries: { tag: string }[]
}

describe('a migration applied to a database that already has rows', () => {
  for (let step = FIRST_SEEDED_STEP; step < migrations.length; step += 1) {
    const tag = journal.entries[step]?.tag ?? `#${step + 1}`

    test(`${tag} keeps the rows seeded at ${step}`, async () => {
      const ctx = await createTestContext({ migrate: false })
      try {
        await migrateTo(ctx.db, step)
        const seeded = await seedEveryTable(ctx.db)
        await migrate(ctx.db, { migrationsFolder })
        await expectRowsSurvive(ctx.db, seeded)
      } finally {
        await ctx.drop()
      }
    })
  }
})

describe('the row seeder itself', () => {
  // The safety net for the safety net: if a CHECK spans two columns, the generic "0 everywhere"
  // row can no longer be written, and the replay test would fail for a reason that has nothing to
  // do with the migration under review.
  test('can put a row in every table of the current schema', async () => {
    const ctx = await createTestContext()
    try {
      const seeded = await seedEveryTable(ctx.db)

      expect(seeded.map((row) => row.table)).toContain('availability')
      await expectRowsSurvive(ctx.db, seeded)
    } finally {
      await ctx.drop()
    }
  })
})

/**
 * The one migration whose *data* half is the point. The generic replay above proves 0029 survives
 * rows; it cannot prove the merge did what the SQL claims, because "a row still exists" is true
 * of a duplicate too.
 */
describe('0029 merges opponents that differed only by whitespace', () => {
  const before = journal.entries.findIndex((entry) => entry.tag.startsWith('0029'))

  test('keeps the oldest row, repoints every matchday at it, and leaves other names alone', async () => {
    const ctx = await createTestContext({ migrate: false })
    const now = new Date()
    const userId = crypto.randomUUID()
    const teamId = crypto.randomUUID()

    // The keeper is the *older* row: the merge must not depend on which spelling a member typed
    // first in the evening, so the rule is "oldest wins", and the assertion says so.
    const keeperId = crypto.randomUUID()
    const loserId = crypto.randomUUID()
    const otherId = crypto.randomUUID()
    const matchdayOfLoser = crypto.randomUUID()
    const matchdayOfKeeper = crypto.randomUUID()
    const matchdayOfOther = crypto.randomUUID()

    try {
      await migrateTo(ctx.db, before)

      await ctx.db.insert(user).values({
        id: userId,
        name: 'Fold Tester',
        email: `fold-${userId}@example.test`,
        createdAt: now,
        updatedAt: now,
      })
      await ctx.db.insert(teams).values({
        id: teamId,
        name: 'Fold Team',
        slug: `fold-${teamId}`,
        createdBy: userId,
        createdAt: now,
      })

      /*
       * Raw SQL, naming only the columns that exist **at 0029**. Drizzle inserts every column of the
       * current schema, so a column added later (0030's `multisearchUrl`) would be sent to a table that
       * does not have it yet — the seeder must speak the schema of the migration under test, not today's.
       */
      await ctx.db.execute(sql`
        insert into "opponent" ("id", "teamId", "name", "createdAt") values
          (${keeperId}, ${teamId}, ${' Anes '}, ${new Date(now.getTime() - 2000).toISOString()}),
          (${loserId}, ${teamId}, ${'anes'}, ${new Date(now.getTime() - 1000).toISOString()}),
          (${otherId}, ${teamId}, ${'Zzz'}, ${now.toISOString()})
      `)

      const fixture = (id: string, opponentId: string) => ({
        id,
        teamId,
        opponentId,
        type: 'scrim' as const,
        playDate: '2026-12-01',
        startMinute: 1140,
        bestOf: 1,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      })
      await ctx.db
        .insert(matchdays)
        .values([
          fixture(matchdayOfKeeper, keeperId),
          fixture(matchdayOfLoser, loserId),
          fixture(matchdayOfOther, otherId),
        ])

      await migrate(ctx.db, { migrationsFolder })

      const remaining = await ctx.db.select().from(opponents)
      expect(remaining.filter((row) => row.teamId === teamId)).toHaveLength(2)

      // the whitespace was folded, not just the case
      const keeper = remaining.find((row) => row.id === keeperId)
      expect(keeper?.name).toBe('Anes')
      expect(remaining.some((row) => row.id === loserId)).toBe(false)
      expect(remaining.some((row) => row.id === otherId)).toBe(true)

      // no fixture lost its opponent
      const fixtures = await ctx.db.select().from(matchdays)
      const opponentOf = (id: string) => fixtures.find((row) => row.id === id)?.opponentId
      expect(opponentOf(matchdayOfKeeper)).toBe(keeperId)
      expect(opponentOf(matchdayOfLoser)).toBe(keeperId)
      expect(opponentOf(matchdayOfOther)).toBe(otherId)

      // and the new index is what holds the line from here on
      const attempt = ctx.db.insert(opponents).values({
        id: crypto.randomUUID(),
        teamId,
        name: '  ANES  ',
        createdAt: now,
      })
      const refused = await Promise.resolve(attempt).then(
        () => null,
        (error: unknown) => error,
      )
      expect(uniqueViolation(refused)).toBe('opponent_teamId_name_lower_idx')
    } finally {
      await ctx.drop()
    }
  })
})
