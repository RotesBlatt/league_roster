import {
  BACKFILL_PRESETS,
  DIVISIONS,
  ENEMY_KINDS,
  GAME_RESULTS,
  GAME_SIDES,
  MATCH_SIDES,
  MATCH_SOURCES,
  MATCHDAY_STATUSES,
  MATCHDAY_TYPES,
  MEMBER_STATUSES,
  POOL_KINDS,
  QUEUES,
  RESULT_SOURCES,
  ROLES,
  TAGGABLE_KINDS,
  TIERS,
  TOURNAMENT_KINDS,
  USER_ROLES,
} from '@lol/shared'
import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { RiotMatchPayload } from '../riot/wire.ts'
import { sqlNumberList, sqlStringList } from './enum-list.ts'

/**
 * Postgres schema.
 * Better Auth core tables (user / session / account / verification) use the exact field
 * names @better-auth/drizzle-adapter expects for provider "pg".
 */

const createdAt = timestamp('createdAt', { withTimezone: true, mode: 'date' })
const updatedAt = timestamp('updatedAt', { withTimezone: true, mode: 'date' })

/**
 * `CHECK (col IN (…))` whose value list is generated from the shared array (quick-wins.md D1).
 *
 * The alternative — typing the values out here — is the duplication trap B2 already bit us with:
 * it is right on the day it is written and drifts silently afterwards. With this, adding a role is
 * one edit in `@lol/shared` plus `bun run db:generate`.
 *
 * `sql.raw` because a migration is DDL: there is no statement to bind a parameter to, so the
 * quoted list has to be part of the SQL text.
 */
const enumCheck = (name: string, column: AnyPgColumn, values: readonly string[]) =>
  check(name, sql`${column} in ${sql.raw(sqlStringList(values))}`)

/** The numeric twin of `enumCheck`, for a vocabulary whose values are numbers (`MATCH_SIDES`). */
const enumNumberCheck = (name: string, column: AnyPgColumn, values: readonly number[]) =>
  check(name, sql`${column} in ${sql.raw(sqlNumberList(values))}`)

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull().default(false),
  image: text('image'),
  createdAt: createdAt.notNull(),
  updatedAt: updatedAt.notNull(),
})

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expiresAt', { withTimezone: true, mode: 'date' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: createdAt.notNull(),
    updatedAt: updatedAt.notNull(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('session_userId_idx').on(table.userId)],
)

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('accountId').notNull(),
    providerId: text('providerId').notNull(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: timestamp('accessTokenExpiresAt', { withTimezone: true, mode: 'date' }),
    refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt', { withTimezone: true, mode: 'date' }),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt.notNull(),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [index('account_userId_idx').on(table.userId)],
)

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expiresAt', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAt,
    updatedAt: updatedAt,
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
)

/**
 * What a player says about themselves — one row per person, global, and independent of any team.
 * Player-owned (player-profiles.md §2): the roster entry a captain writes is a different table.
 *
 * No row at all means "never set up"; the profile is then judged complete by
 * `missingProfileFields` in @lol/shared, never by a stored flag.
 */
export const profile = pgTable(
  'profile',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: 'cascade' }),
    displayName: text('displayName').notNull(),
    /** Position preference (TOP…SUP), not the permission — that is `membership.role`. */
    preferredRole: text('preferredRole', { enum: ROLES }).notNull(),
    /**
     * `YYYY-MM-DD`: a birthday is a wall-clock date, so it must not become an instant.
     * **Nullable on purpose** — it is personal data, and someone who declines to share it must
     * not be nagged or forced to invent a date. A null birthday is not "incomplete"; it is a person
     * who chose not to say, and the birthday list simply skips them.
     */
    birthday: date('birthday', { mode: 'string' }),
    updatedAt: updatedAt.notNull(),
  },
  // the position is one of five; a raw SQL write must not be able to invent a sixth
  (table) => [enumCheck('profile_preferredRole_check', table.preferredRole, ROLES)],
)

/**
 * A League account the player owns. Several per person, **at most one main**.
 *
 * The main is a partial unique index rather than a `mainAccountId` on `profile`: the latter can
 * point at nothing, or at another user's account, after two independent updates.
 *
 * `puuid` is Riot's stable identity (renames change the Riot ID); it stays NULL until validation
 * exists, and becomes required the moment it does — see docs/ideas/integrations/riot-api.md.
 */
export const riotAccounts = pgTable(
  'riot_account',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    gameName: text('gameName').notNull(),
    tagLine: text('tagLine').notNull(),
    /** Platform code (`euw1`, `eun1`, …) — decides which host answers summoner/rank later. */
    platform: text('platform').notNull().default('euw1'),
    /**
     * Riot's stable identity. **Required**: an account is only stored when Riot resolved it, so
     * there is no such thing as a row without one (decided 2026-11-21, see the docs patch —
     * it reverses "degrade, never block" for adding an account).
     */
    puuid: text('puuid').notNull(),
    /**
     * The snapshot (riot-api.md §8): only facts we cannot recompute. Nullable throughout — an
     * account Riot could not be reached for is a valid row, and "unverified" is a badge, not an
     * error. Both queues are stored independently: solo-only is the common case.
     */
    summonerLevel: integer('summonerLevel'),
    profileIconId: integer('profileIconId'),
    soloTier: text('soloTier', { enum: TIERS }),
    soloDivision: text('soloDivision', { enum: DIVISIONS }),
    soloLP: integer('soloLP'),
    flexTier: text('flexTier', { enum: TIERS }),
    flexDivision: text('flexDivision', { enum: DIVISIONS }),
    flexLP: integer('flexLP'),
    ranked5Tier: text('ranked5Tier', { enum: TIERS }),
    ranked5Division: text('ranked5Division', { enum: DIVISIONS }),
    ranked5LP: integer('ranked5LP'),
    isMain: boolean('isMain').notNull().default(false),
    /** null = typed in, never checked against Riot: shown as "unverified", not as an error. */
    verifiedAt: timestamp('verifiedAt', { withTimezone: true, mode: 'date' }),
    fetchedAt: timestamp('fetchedAt', { withTimezone: true, mode: 'date' }),
    /**
     * When Riot answered a **different** puuid for this Riot ID and the row was repaired in place
     * (B3). `null` = never re-resolved. The badge the profile shows reads off this, so a repaired
     * identity is visible rather than silent.
     */
    reResolvedAt: timestamp('reResolvedAt', { withTimezone: true, mode: 'date' }),
    /**
     * `null` = live. Removing an account sets this instead of deleting the row
     * (match-history.md §5.6): `match_participant` stores a puuid and only this table says whose it
     * is, so a delete would leave every stored game attributed to nobody — permanently, because
     * the puuid is the only path back.
     */
    archivedAt: timestamp('archivedAt', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt.notNull(),
  },
  (table) => [
    // the label is unique per person **among live accounts**: an archived row must not reserve its
    // Riot ID, or removing an account would make re-adding it a 409 forever
    uniqueIndex('riot_account_userId_riot_id_idx')
      .on(table.userId, table.gameName, table.tagLine)
      .where(sql`${table.archivedAt} is null`),
    uniqueIndex('riot_account_one_main_idx').on(table.userId).where(sql`${table.isMain}`),
    // the snapshot's vocabulary is Riot's, but the columns are plain text: without these, a typo in
    // a mapping is stored and only shows up as a missing rank badge
    enumCheck('riot_account_soloTier_check', table.soloTier, TIERS),
    enumCheck('riot_account_soloDivision_check', table.soloDivision, DIVISIONS),
    enumCheck('riot_account_flexTier_check', table.flexTier, TIERS),
    enumCheck('riot_account_flexDivision_check', table.flexDivision, DIVISIONS),
    enumCheck('riot_account_ranked5Tier_check', table.ranked5Tier, TIERS),
    enumCheck('riot_account_ranked5Division_check', table.ranked5Division, DIVISIONS),
  ],
)

/**
 * A person's place on **one team's** roster — the captain-owned half of the split
 * (player-profiles.md §2). The player owns `profile` and `riot_account`; the captain owns the note,
 * whether the entry is active, and may override the position the player stated.
 *
 * There is deliberately no `displayName` and no Riot ID here: those live on the profile, so a
 * player editing them shows up in the roster without a sync step — by construction, not by a job.
 *
 * `userId` is **not** nullable: a roster entry is a member of the team, always. That is enforced in
 * the database by a composite foreign key onto `membership (teamId, userId)` rather than trusted to
 * a route, and it cascades — leaving the team removes the entry without a cleanup job
 * (player-profiles.md §9.4). A captain can no longer type in somebody who has not joined.
 */
export const rosterEntries = pgTable(
  'roster_entry',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: text('userId').notNull(),
    /**
     * The account this player uses **for this team** — his main is not necessarily the one he
     * plays here. null falls back to his main account (`composeRoster`), and deleting the account
     * clears the choice rather than the whole entry.
     */
    accountId: text('accountId').references(() => riotAccounts.id, { onDelete: 'set null' }),
    note: text('note'),
    /** null → the team uses the player's own `profile.preferredRole`. */
    roleOverride: text('roleOverride', { enum: ROLES }),
    isActive: boolean('isActive').notNull().default(true),
    createdAt: createdAt.notNull(),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [
    // one entry per person per team — meaningful now that userId cannot be null
    unique('roster_entry_teamId_userId_idx').on(table.teamId, table.userId),
    index('roster_entry_teamId_idx').on(table.teamId),
    // "on the roster" and "is a member" are the same fact, so the database says so. It targets
    // membership's existing UNIQUE (teamId, userId); a user leaving removes the entry by cascade.
    foreignKey({
      columns: [table.teamId, table.userId],
      foreignColumns: [memberships.teamId, memberships.userId],
      name: 'roster_entry_membership_fk',
    }).onDelete('cascade'),
    enumCheck('roster_entry_roleOverride_check', table.roleOverride, ROLES),
  ],
)

/** A team of players. */
export const teams = pgTable(
  'team',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** a few characters, for badges and the switcher: "DBW". Optional. */
    shortName: text('shortName'),
    slug: text('slug').notNull().unique(),
    /**
     * The IANA zone the planner speaks in. Availability is wall clock (§3 of
     * availability-planner.md), so the team carries the zone and every render uses it — a DST
     * switch must not move everybody's evening by an hour.
     */
    timezone: text('timezone').notNull().default('Europe/Berlin'),
    /**
     * The captain's manual skip-ahead: a floor for the derived window (§5). `max(today, floor)`
     * is self-healing — once the calendar catches up the skip stops mattering, and null means
     * "this week". Never a counter, which would leave a team permanently ahead.
     */
    plannerStart: date('plannerStart', { mode: 'string' }),
    createdAt: createdAt.notNull(),
    createdBy: text('createdBy')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
  },
  (table) => [index('team_name_idx').on(table.name)],
)

/** Maps a user to a team. */
export const memberships = pgTable(
  'membership',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: USER_ROLES }).notNull().default('member'),
    status: text('status', { enum: MEMBER_STATUSES }).notNull().default('active'),
    joinedAt: timestamp('joinedAt', { withTimezone: true, mode: 'date' }).notNull(),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [
    unique('membership_teamId_userId_idx').on(table.teamId, table.userId),
    // the two columns the whole permission model reads: Elysia validates them on the way in, the
    // assignability of `role: 'captain '` in the other direction is what this catches
    enumCheck('membership_role_check', table.role, USER_ROLES),
    enumCheck('membership_status_check', table.status, MEMBER_STATUSES),
  ],
)

/**
 * Shareable invite links. `code` is what goes into /join/<code>.
 *
 * `code` is UNIQUE, and in Postgres that *is* a btree index — a second plain index on the same
 * column would only cost writes (dropped in 0014).
 */
export const invites = pgTable('invite', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  note: text('note'),
  createdBy: text('createdBy')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  maxUses: integer('maxUses').notNull().default(1),
  uses: integer('uses').notNull().default(0),
  teamId: text('teamId')
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expiresAt', { withTimezone: true, mode: 'date' }),
  revokedAt: timestamp('revokedAt', { withTimezone: true, mode: 'date' }),
  createdAt: createdAt.notNull(),
})

/**
 * One planning week of one team. Kept as a table even though the window is derived (§5): it is the
 * FK anchor for availability, the home of per-week metadata (`unlockedAt`), and its UNIQUE makes
 * lazy creation idempotent (`INSERT … ON CONFLICT DO NOTHING`), so no cron has to provision it.
 *
 * `startsOn` is always a Monday. Nothing is ever deleted: a week that leaves the window is history.
 */
export const weeks = pgTable(
  'week',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    startsOn: date('startsOn', { mode: 'string' }).notNull(),
    createdBy: text('createdBy')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    createdAt: createdAt.notNull(),
    /** Captain opened a past week for writing. Gates editing only, never visibility (§5). */
    unlockedAt: timestamp('unlockedAt', { withTimezone: true, mode: 'date' }),
    /**
     * Captain's statement "we looked, there is nothing this week" (§12.11). Not a skip: the
     * window does not move, and answers/windows are kept — this only labels the week.
     */
    noPractice: boolean('noPractice').notNull().default(false),
  },
  (table) => [unique('week_teamId_startsOn_idx').on(table.teamId, table.startsOn)],
)

/**
 * "I answered this week" — separate from availability on purpose (§4). Someone free nowhere has
 * zero availability rows either way; without this row, "I answered: nothing" and "I forgot" are
 * the same thing, and the captain cannot chase the people he actually needs to chase.
 */
export const answers = pgTable(
  'answer',
  {
    id: text('id').primaryKey(),
    weekId: text('weekId')
      .notNull()
      .references(() => weeks.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    submittedAt: timestamp('submittedAt', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [unique('answer_weekId_userId_idx').on(table.weekId, table.userId)],
)

/**
 * A member's free stretches in one week, in minutes from midnight on the team's wall clock.
 *
 * Half-open `[startMinute, endMinute)`, with `endMinute = 1440` meaning "until midnight" —
 * deliberately not 0, which would be a zero-length interval or a wrap (§3). The CHECKs are the
 * same rule the write path enforces, so a bad interval cannot exist even if a route forgets.
 *
 * `dayOfWeek` is relative to `week.startsOn`; storing an absolute date per interval would
 * duplicate that anchor and let the two drift.
 */
export const availability = pgTable(
  'availability',
  {
    id: text('id').primaryKey(),
    weekId: text('weekId')
      .notNull()
      .references(() => weeks.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('dayOfWeek').notNull(),
    startMinute: integer('startMinute').notNull(),
    endMinute: integer('endMinute').notNull(),
    createdAt: createdAt.notNull(),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [
    index('availability_weekId_idx').on(table.weekId),
    check('availability_dayOfWeek_check', sql`${table.dayOfWeek} between 0 and 6`),
    check(
      'availability_minutes_check',
      sql`${table.startMinute} >= 0 and ${table.endMinute} <= 1440 and ${table.endMinute} > ${table.startMinute}`,
    ),
  ],
)

/**
 * A member's standing times — "Tuesdays 20:00–23:00, every week" (§4b). A template, never a live
 * join: an unanswered week is *shown* with these cells, and the first save writes them into
 * `availability` as ordinary rows. So editing the template can only affect weeks nobody has
 * answered yet, and the aggregation reads exactly one table.
 *
 * Per team per user, not on `profile`: two teams may meet on different evenings. The composite FK
 * onto `membership` makes "has a standing schedule here" and "is a member here" the same fact,
 * the same way `roster_entry` does — leaving the team removes the template.
 */
export const availabilityTemplates = pgTable(
  'availability_template',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: text('userId').notNull(),
    dayOfWeek: integer('dayOfWeek').notNull(),
    startMinute: integer('startMinute').notNull(),
    endMinute: integer('endMinute').notNull(),
    createdAt: createdAt.notNull(),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [
    index('availability_template_teamId_userId_idx').on(table.teamId, table.userId),
    foreignKey({
      columns: [table.teamId, table.userId],
      foreignColumns: [memberships.teamId, memberships.userId],
      name: 'availability_template_membership_fk',
    }).onDelete('cascade'),
    check('availability_template_dayOfWeek_check', sql`${table.dayOfWeek} between 0 and 6`),
    check(
      'availability_template_minutes_check',
      sql`${table.startMinute} >= 0 and ${table.endMinute} <= 1440 and ${table.endMinute} > ${table.startMinute}`,
    ),
  ],
)

/**
 * A player's champion pool — the header row (champion-pools.md §4, §5).
 *
 * It exists for `version` and `updatedAt`: both are facts about the *whole* pool, not about one list
 * or one entry, and "updated 3 days ago" would otherwise be `max(entry.updatedAt)` — which lies
 * after a clear (an empty pool would look never touched). A player who never saved has no row and
 * reads as `version: 0` with three empty lists.
 *
 * `ownerId` is the **person**, not a roster row and not a team (§3): leaving a team must not delete
 * a decade of opinions, and one player in two teams has one pool. The cascade is on `user`, so a
 * deleted account takes its pool with it.
 */
export const pools = pgTable('pool', {
  /** `user.id` — the pool is about the player, and a profile is 1:1 with a user today. */
  ownerId: text('ownerId')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  /**
   * Optimistic concurrency (§5). Bumped by every successful `PUT`, never by a read: two tabs, or a
   * phone left open from yesterday, must get a 409 instead of silently overwriting a reorder.
   */
  version: integer('version').notNull().default(0),
  updatedAt: updatedAt.notNull(),
})

/**
 * One champion of one list. Four kinds (`main` / `situational` / `blind` / `wip`) in **one table**,
 * because they all *are* the same thing: an ordered set of champion ids owned by exactly one person —
 * same guard, same drag component, same endpoint. Only the label, the cap and where the page draws
 * it (`wip` last, behind a divider) differ.
 *
 * `position` is dense `0..n-1` and is rewritten on every write; the order *is* the information
 * ("Sion, Ornn, Tahm Kench" says Sion is my first answer). The whole list is deleted and re-inserted
 * in one transaction, so no intermediate state with a duplicate position can reach the constraint.
 *
 * **`championId` is an opaque integer with deliberately no foreign key** to `champion` (§10.8): a
 * champion that patches away must not delete somebody's intent, and the label is a lookup in the
 * cache, never a copy on this row.
 */
export const poolEntries = pgTable(
  'pool_entry',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => pools.ownerId, { onDelete: 'cascade' }),
    kind: text('kind', { enum: POOL_KINDS }).notNull(),
    championId: integer('championId').notNull(),
    position: integer('position').notNull(),
    createdAt: createdAt.notNull(),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [
    // once per list; the same champion may still be in `blind` or `wip` and in a pool section (§6)
    unique('pool_entry_owner_kind_champion_idx').on(table.ownerId, table.kind, table.championId),
    /**
     * Dense positions, one row each. **`DEFERRABLE INITIALLY DEFERRED` in the migration** — drizzle
     * cannot express that, so 0016 is hand-edited; this declaration is what keeps the constraint
     * visible in the schema. The write path deletes and re-inserts inside one transaction, so even a
     * plain constraint would hold; the deferred one is the second line of defence, and the
     * reorder-in-both-directions test is what keeps this comment honest.
     */
    unique('pool_entry_owner_kind_position_idx').on(table.ownerId, table.kind, table.position),
    index('pool_entry_ownerId_idx').on(table.ownerId),
    enumCheck('pool_entry_kind_check', table.kind, POOL_KINDS),
    // the cap (15) is a rule in `@lol/shared`, not a database fact: it is a sanity bound that may
    // change, and a CHECK would turn that into a migration plus a data fix
    check('pool_entry_position_check', sql`${table.position} >= 0`),
  ],
)

/**
 * One patch we hold champion labels for (hexserve-champion-data.md §4, §5). Retention keeps two,
 * so this table normally has two rows — and it is where the patch's own facts live, once:
 *
 * - `publishedAt` / `publishedAtTimestamp` are `version.json`'s `lastUpdate` / `timestamp`: when
 *   the dump published the patch. **`publishedAtTimestamp` is the only ordering key retention may
 *   use** — `16.9.1` sorts after `16.10.1` as text (§5 trap #2), and a column cannot fall into it.
 * - `fetchedAt` is when we last pulled this patch's champion list. It belongs here rather than on
 *   the 173 label rows, which would store one fact 173 times.
 *
 * Storing these is what lets a page still say "Patch 16.23.1, published 19.11." while the dump is
 * unreachable (§7) — the fallback is the rows we already have, not a live read that just failed.
 */
export const championPatches = pgTable('champion_patch', {
  /** The full patch (`16.23.1`) — the directory name, not the icon path's `16.23`. */
  patch: text('patch').primaryKey(),
  publishedAt: timestamp('publishedAt', { withTimezone: true, mode: 'date' }).notNull(),
  publishedAtTimestamp: integer('publishedAtTimestamp').notNull(),
  fetchedAt: timestamp('fetchedAt', { withTimezone: true, mode: 'date' }).notNull(),
})

/**
 * The champion cache itself (hexserve-champion-data.md §4, §5) — the one cache in this design that
 * earns its table: a fixed snapshot whose invalidation trigger has a name (*a new version in
 * `version.json`*), so it is never invalidated by time.
 *
 * **Two patches at once**, hence the composite primary key: on patch day tonight's games were
 * played on yesterday's version, and the older rows are the lookup safety net. A single-column key
 * on `championId` would look correct on an empty database and destroy half the cache on the first
 * refresh.
 *
 * The cascade to `champion_patch` makes pruning one statement — delete the patch, its labels
 * follow — and makes a label that belongs to no patch impossible rather than merely unlikely.
 *
 * Nothing else points here: a match or a pool entry that references a champion id this dump does
 * not know is accepted and rendered as unknown (§8). **We store ids, we render labels** — no
 * champion name or icon is ever copied onto the row that references it.
 *
 * `iconUrl` is stored as the dump gives it: it points at CommunityDragon and its path segment is
 * `major.minor` while the directory is the full patch, which must not be derived by string surgery.
 */
export const champions = pgTable(
  'champion',
  {
    /** The full patch (`16.23.1`) — the directory name, not the icon path's `16.23`. */
    patch: text('patch').notNull(),
    /** The dump's numeric `id`, which is what Riot's match data references (not `key`). */
    championId: integer('championId').notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    iconUrl: text('iconUrl').notNull(),
    /** Hints only, never a filter (§9.5); absent in the dump becomes an empty list. */
    positions: text('positions').array().notNull().default(sql`'{}'::text[]`),
    roles: text('roles').array().notNull().default(sql`'{}'::text[]`),
    /** The locale the names were fetched in — `en_US` today, a column so it is not a schema change later. */
    locale: text('locale').notNull().default('en_US'),
  },
  (table) => [
    primaryKey({ columns: [table.patch, table.championId] }),
    // the read resolves one label per id across the retained patches, so it filters on the id
    index('champion_championId_idx').on(table.championId),
    foreignKey({
      columns: [table.patch],
      foreignColumns: [championPatches.patch],
      name: 'champion_patch_fk',
    }).onDelete('cascade'),
  ],
)

/**
 * One **game**, whoever played it (match-history.md §5, §5.2, §5.3, §5.8, §6).
 *
 * Two rules are encoded here and nowhere else:
 *
 * 1. **Tenancy exemption.** There is deliberately no `teamId`. A game belongs to Riot, not to a
 *    tenant; which team may see it is decided by the join `match_participant ⋈ riot_account` at
 *    query time (§5.2). That is what makes a game already stored never fetched again, for anyone.
 *    Every read must therefore start *from the team's accounts*, never `FROM match`.
 * 2. **One row per game.** `UNIQUE ("riotMatchId")` is what lets the hourly loop insert with
 *    `ON CONFLICT DO NOTHING` and stay idempotent however many of our accounts saw the same game
 *    (§4.4). A `manual` row is the only kind allowed to carry no Riot id at all.
 *
 * `gameStartAt` is `timestamptz` (§5.3): a match happened at one instant, unlike the planner's wall
 * clock. Do not "fix" one of the two to match the other.
 *
 * The Riot fact columns are nullable **for the manual writer**, not as a fallback: a hand-entered
 * scrim has a date, our five and a win, and no `queueId`, no `gameVersion`, no `durationSeconds`
 * (§5.8). The CHECK below is what keeps that from becoming an excuse: a row claiming `source =
 * 'riot'` must carry the id it was fetched under.
 */
export const matches = pgTable(
  'match',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: MATCH_SOURCES }).notNull(),
    /** Riot's `EUW1_7123456789` — NULL only on a manual row, and settable later when one is linked. */
    riotMatchId: text('riotMatchId'),
    platformId: text('platformId'),
    gameStartAt: timestamp('gameStartAt', { withTimezone: true, mode: 'date' }).notNull(),
    gameEndAt: timestamp('gameEndAt', { withTimezone: true, mode: 'date' }),
    durationSeconds: integer('durationSeconds'),
    queueId: integer('queueId'),
    gameType: text('gameType'),
    gameVersion: text('gameVersion'),
    /** Who typed in a manual row — ownership, and "who may fix this typo?" (§5.8, §10.14). */
    createdByTeamId: text('createdByTeamId').references(() => teams.id, { onDelete: 'set null' }),
    createdBy: text('createdBy').references(() => user.id, { onDelete: 'set null' }),
    fetchedAt: timestamp('fetchedAt', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    // the loop's existence probe, and the reason a second account never re-fetches a game
    unique('match_riotMatchId_idx').on(table.riotMatchId),
    // the games list's default sort and its cursor (§9), and the scope filter's other half
    index('match_gameStartAt_idx').on(table.gameStartAt),
    index('match_queueId_idx').on(table.queueId),
    index('match_source_idx').on(table.source),
    enumCheck('match_source_check', table.source, MATCH_SOURCES),
    check(
      'match_riot_id_check',
      sql`${table.source} <> 'riot' or ${table.riotMatchId} is not null`,
    ),
  ],
)

/**
 * The **verbatim Riot payload** for one game (match-history.md §5), kept beside the derived rows.
 *
 * Why a table and not more columns: `match`/`match_participant` hold the fields we *read*, and
 * "what else was in that game?" would otherwise cost one column and one migration per question —
 * forever, because Riot ships new fields every patch. The payload is an archive, so it is stored
 * uninterpreted and every fact we do read stays a real column (an indexed `match_participant.kills`
 * answers statistics; `payload #>> '{info,...}'` is a full scan of a TOASTed blob).
 *
 * Why its own table: a games list must not drag 60 KB per row through the driver because somebody
 * wrote `select *`. Nothing joins here by default, and `matchId` as the **primary key** gives the
 * writer the same `ON CONFLICT DO NOTHING` idempotency `UNIQUE ("riotMatchId")` gives `match`.
 *
 * `payloadVersion` is what lets a future reader tell "written under the v5 shape of 2026" from
 * "written under whatever replaced it". Defaulted, so a writer never has to pass today's number.
 */
export const matchRaw = pgTable('match_raw', {
  matchId: text('matchId')
    .primaryKey()
    .references(() => matches.id, { onDelete: 'cascade' }),
  payload: jsonb('payload').$type<RiotMatchPayload>().notNull(),
  payloadVersion: integer('payloadVersion').notNull().default(1),
  /** When the body was received, which is not `match.fetchedAt`: a later backfill must not fake it. */
  fetchedAt: timestamp('fetchedAt', { withTimezone: true, mode: 'date' }).notNull(),
})

/**
 * One participant of one game — **all ten of them, not just ours** (match-history.md §5.1).
 *
 * The lane partner / lane opponent columns of the sheet come from the *other* nine, so a
 * participant-only store would need a second Riot request per game to render them; "how many of
 * ours" becomes a join instead of a stored count. Volume is a non-issue: ~600 rows/day.
 *
 * Every fact column is nullable on purpose. A hand-entered row has "who + champion + won?" and
 * nothing else, and an unknown opponent is a row with a slot and no puuid — **never a fake puuid**.
 * Hence the *partial* unique: `(matchId, puuid)` must not collapse the NULLs of two unknown
 * opponents into one conflict.
 *
 * **Two ways to say who played**, and every row uses one of them:
 *
 * - `puuid` — a Riot row, attributed by the join `⋈ riot_account` at query time (§5.2, §5.6);
 * - `userId` — a hand-entered row, where the honest fact is *which member* played, not which of
 *   their accounts was in the game hours ago (§5.8).
 *
 * There is deliberately **no** unique on `(matchId, userId)`: the same person in one game on two of
 * their own accounts, or two of ours on opposing sides, are both legal (§5.2).
 *
 * `championId` carries no foreign key to `champion` (like `pool_entry`): a champion the dump does
 * not know yet must not refuse the game. We store ids, we render labels.
 */
export const matchParticipants = pgTable(
  'match_participant',
  {
    id: text('id').primaryKey(),
    matchId: text('matchId')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    /** Riot's `teamId` of the participant: 100 or 200, stored verbatim (§5). */
    side: integer('side').notNull(),
    /** Riot's `participantId`, 1–10. Kept because it is the only stable ordering within a match. */
    slot: integer('slot').notNull(),
    /** Riot's identity of the player; no FK, because a puuid we hold no account for is legal (§5.6). */
    puuid: text('puuid'),
    /**
     * The **person** — set only on a hand-entered row, where "which member played" is the fact
     * somebody actually knows. `set null` rather than `cascade`: an account we delete must not take
     * a game with it, because other people's champion stats are computed from that row (§5.6).
     */
    userId: text('userId').references(() => user.id, { onDelete: 'set null' }),
    /** `TOP`/`JUNGLE`/`MIDDLE`/`BOTTOM`/`UTILITY`, empty for non-SR — mapped in one shared function. */
    teamPosition: text('teamPosition'),
    championId: integer('championId'),
    win: boolean('win'),
    kills: integer('kills'),
    deaths: integer('deaths'),
    assists: integer('assists'),
    cs: integer('cs'),
    goldEarned: integer('goldEarned'),
    visionScore: integer('visionScore'),
  },
  (table) => [
    // one body per slot per side — a duplicate is a parsing bug, not a second player
    unique('match_participant_match_side_slot_idx').on(table.matchId, table.side, table.slot),
    // one row per person per game, but only where we know the person (see the class comment)
    uniqueIndex('match_participant_match_puuid_idx')
      .on(table.matchId, table.puuid)
      .where(sql`${table.puuid} is not null`),
    // the read side: "our participant rows" starts here, and champion stats group by the other
    index('match_participant_puuid_idx').on(table.puuid),
    index('match_participant_championId_idx').on(table.championId),
    enumNumberCheck('match_participant_side_check', table.side, MATCH_SIDES),
    check('match_participant_slot_check', sql`${table.slot} between 1 and 10`),
  ],
)

/**
 * Everything **human** about one match, per team (match-history.md §5.4, §5.5, §6, §10.7).
 *
 * Two fields, one reason: the sync's write path does not reach this table. A nullable `note` column
 * on `match` would rest on a discipline ("never upsert this one") that a later `...spread` breaks
 * silently — the bug `players.ts` already had. The safest manual field is one the background job
 * cannot name.
 *
 * Per **team**, not per match: a note is the team's opinion, and two teams that played each other
 * each keep their own. `taggedKind` is the single answer to "what kind of game was this?" for a
 * row Riot cannot classify — a hand-entered scrim (§5.8) or a Riot game somebody re-tagged (§6).
 * Precedence stays `tournament.kind → taggedKind → classifyQueue → 'other'`, decided in one shared
 * function; this table only stores the human step.
 */
export const matchAnnotations = pgTable(
  'match_annotation',
  {
    matchId: text('matchId')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    note: text('note'),
    /** NULL means "nobody overrode this" — never a stored default, which would outrank `queueId`. */
    taggedKind: text('taggedKind', { enum: TAGGABLE_KINDS }),
    updatedBy: text('updatedBy').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.matchId, table.teamId] }),
    index('match_annotation_teamId_idx').on(table.teamId),
    enumCheck('match_annotation_taggedKind_check', table.taggedKind, TAGGABLE_KINDS),
  ],
)

/**
 * A listed Riot match whose detail call never resolves (match-history.md §4.3).
 *
 * One row, because the retry *is* the bug: Riot has transient gaps and very old games get pruned, so
 * without this the hourly cycle would re-request the same 404 forever and call it progress. Keyed by
 * the Riot id itself: the skip exists before (or without) a `match` row.
 */
export const matchSkips = pgTable('match_skip', {
  matchId: text('matchId').primaryKey(),
  reason: text('reason').notNull(),
  attempts: integer('attempts').notNull().default(0),
  lastAttemptAt: timestamp('lastAttemptAt', { withTimezone: true, mode: 'date' }).notNull(),
})

/**
 * A tournament or practice block whose codes we can query (match-history.md §4.7, §6).
 *
 * **`teamId` is ours, not Riot's.** The membership rows come from Riot, but the *label* — is this a
 * tournament, a scrim block or practice — is one human decision per team, and a captain of one team
 * must never see or relabel another's. The doc's §5 sketch predates tenancy and omitted it.
 *
 * **Only `platformId` is stored**, not a region as well: tournament-v5 is platform-routed (`euw1`),
 * and the region is derived everywhere else (riot-api.md §2). Storing both invites the two to drift.
 *
 * **`providerId`/`riotTournamentId` are nullable, and that is §10.12's point.** The useful half of
 * this feature is *ingesting* a code the league handed out: we never minted its provider or
 * tournament, so neither id exists. Where they do exist they identify the tournament, and the unique
 * index is therefore **partial** — the same shape `riot_account` needed, because NULLs in a plain
 * unique index would not collide (and two unknown league tournaments must both be storable).
 */
export const tournaments = pgTable(
  'tournament',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    /** From `POST /lol/tournament/v5/providers`; `null` for a code somebody else minted. */
    providerId: integer('providerId'),
    /** Riot's tournament id from `POST /tournaments`; likewise `null` for a league code. */
    riotTournamentId: integer('riotTournamentId'),
    name: text('name').notNull(),
    /** Platform-routed family (`euw1`), the same family summoner-v4 uses. */
    platformId: text('platformId').notNull(),
    /** The human label every game on these codes inherits (§6). */
    kind: text('kind', { enum: TOURNAMENT_KINDS }).notNull(),
    createdBy: text('createdBy').references(() => user.id, { onDelete: 'set null' }),
    createdAt: createdAt.notNull(),
  },
  (table) => [
    uniqueIndex('tournament_riot_idx')
      .on(table.providerId, table.riotTournamentId)
      .where(sql`${table.providerId} is not null and ${table.riotTournamentId} is not null`),
    index('tournament_teamId_idx').on(table.teamId),
    enumCheck('tournament_kind_check', table.kind, TOURNAMENT_KINDS),
  ],
)

/**
 * One code, which is **the only way back to the games played on it** (match-history.md §4.7).
 *
 * Keyed by Riot's own string, because that string is what `games/by-code` takes. A code belongs to
 * exactly one tournament, and a code from a league we cannot query is still recorded — it just never
 * yields games, which the UI shows as "Turnierdaten fehlen" rather than as a missing game.
 *
 * `lastCheckedAt`/`lastGameId` are polling state: "when did we last ask, and what was the newest
 * game id then?" — the cheapest way to skip a request that cannot have new games.
 */
export const tournamentCodes = pgTable(
  'tournament_code',
  {
    code: text('code').primaryKey(),
    tournamentId: text('tournamentId')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    platformId: text('platformId').notNull(),
    lastCheckedAt: timestamp('lastCheckedAt', { withTimezone: true, mode: 'date' }),
    /**
     * Riot's numeric `gameId` (not our `match.id`): the newest one we have seen for this code.
     *
     * **`bigint`, not `integer`** — Riot's game ids are int64 and exceed int4's 2.1e9 (a real one is
     * 7123456789). `mode: 'number'` is safe: 2^53 is far above any game id, and a string here would
     * only move the comparison problem to the caller.
     */
    lastGameId: bigint('lastGameId', { mode: 'number' }),
  },
  (table) => [index('tournament_code_tournamentId_idx').on(table.tournamentId)],
)

/**
 * "This match was played on that code" — the **exact** join (match-history.md §4.7).
 *
 * A membership fact from Riot, not a guess: `games/by-code/{code}` returns numeric game ids, and
 * `matchId` is `{PLATFORM}_{gameId}`. Pairwise counters and timestamp matching were the alternatives,
 * and both are precisely the guess this removes.
 *
 * `PRIMARY KEY (tournamentId, matchId)` is the ingest path's idempotency, exactly as
 * `UNIQUE ("riotMatchId")` is for matches: polling the same code twice writes nothing new.
 *
 * A game is **not** duplicated here — a tournament game is an ordinary `match` row plus this link
 * (§5.9). Storing it twice would double-count it in every champion stat.
 */
export const tournamentGames = pgTable(
  'tournament_game',
  {
    tournamentId: text('tournamentId')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    matchId: text('matchId')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    /** Which of the tournament's codes produced it — a series can span several. */
    tournamentCode: text('tournamentCode')
      .notNull()
      .references(() => tournamentCodes.code, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.tournamentId, table.matchId] }),
    index('tournament_game_matchId_idx').on(table.matchId),
  ],
)

/**
 * The manual refresh cooldown, per **team** (match-history.md §4.6, §5).
 *
 * Per team, not per user or per account: the thing being protected is one shared Riot budget and one
 * shared dataset, so five members clicking in turn must not buy five refreshes. One row, so the
 * state survives a deploy — a `lastClick` in memory would hand everyone a fresh reset exactly when
 * the server restarts.
 *
 * `lastOutcome` is written **on attempt**, not on success (§4.6): a cycle that died on a 429 must
 * still spend the cooldown, otherwise the retry storm is free.
 */
export const matchRefreshes = pgTable('match_refresh', {
  teamId: text('teamId')
    .primaryKey()
    .references(() => teams.id, { onDelete: 'cascade' }),
  lastManualRefreshAt: timestamp('lastManualRefreshAt', {
    withTimezone: true,
    mode: 'date',
  }).notNull(),
  /** Who pressed it — accountability for a shared, rate-limited action. */
  lastManualRefreshBy: text('lastManualRefreshBy').references(() => user.id, {
    onDelete: 'set null',
  }),
  /** A short label (`ok`, `partial`, a Riot error kind), so the next reader knows how it went. */
  lastOutcome: text('lastOutcome').notNull(),
})

/**
 * The captain's backfill request (match-history.md §4.5): "load the last N games of every active
 * member's accounts", once, when a team has no data yet.
 *
 * **The primary key is the team**, which is what makes "one run at a time" a constraint rather than a
 * convention: a second request cannot exist beside the first, so a double click cannot buy two walks
 * of the same roster.
 *
 * `games` is a closed set (`BACKFILL_PRESETS`) with a CHECK generated from the shared array — the
 * same reason every other vocabulary has one (quick-wins.md D1): the route refuses 21, and the
 * database must not disagree about how much of the shared budget a request may spend.
 *
 * There is deliberately **no** `finishedAt`: whether the run is over is `backfillProgress` over
 * `match_backfill_account.doneAt` (§4.5), and a stored copy of a derivation is a copy that can
 * silently disagree. `requestsSpent` and `gamesStored` stay because they are the opposite — actual
 * spend, which nothing in `match` can reconstruct (a game belongs to Riot, not to a team, §5.2).
 */
export const matchBackfills = pgTable(
  'match_backfill',
  {
    teamId: text('teamId')
      .primaryKey()
      .references(() => teams.id, { onDelete: 'cascade' }),
    /** Per **account**, not per member (§10.4). */
    games: integer('games').notNull(),
    requestedBy: text('requestedBy').references(() => user.id, { onDelete: 'set null' }),
    requestedAt: timestamp('requestedAt', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    /** Requests spent so far — the number the budget in §4.5 is measured in. */
    requestsSpent: integer('requestsSpent').notNull().default(0),
    /** Rows this run actually inserted. Lower than `accounts × games` whenever a game was shared. */
    gamesStored: integer('gamesStored').notNull().default(0),
  },
  (table) => [enumNumberCheck('match_backfill_games_check', table.games, BACKFILL_PRESETS)],
)

/**
 * One account's progress in one team's backfill (§4.5).
 *
 * **Keyed by (team, account) rather than by account alone**, and that is the whole point: `riot_account`
 * is global (`match` carries no `teamId`, §5.2), so a member can be backfilled by two teams. A "done"
 * flag on the account row would let team A's run silently complete team B's — which is why the two
 * backfill columns this doc once reserved on `account_sync` are not there.
 *
 * `doneAt` **null means pending** and nothing else does: the worker writes the date it finished, and
 * `backfillProgress` counts it. `lastError` exists so a chunk that died on a 429 is visible instead of
 * looking like an account nobody got to.
 */
export const matchBackfillAccounts = pgTable(
  'match_backfill_account',
  {
    teamId: text('teamId')
      .notNull()
      .references(() => matchBackfills.teamId, { onDelete: 'cascade' }),
    riotAccountId: text('riotAccountId')
      .notNull()
      .references(() => riotAccounts.id, { onDelete: 'cascade' }),
    doneAt: timestamp('doneAt', { withTimezone: true, mode: 'date' }),
    lastAttemptAt: timestamp('lastAttemptAt', { withTimezone: true, mode: 'date' }),
    lastError: text('lastError'),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.riotAccountId] }),
    // Postgres does not index a foreign key on its own: without this, deleting a `riot_account`
    // scans this table to find the rows to cascade.
    index('match_backfill_account_riotAccountId_idx').on(table.riotAccountId),
  ],
)

/**
 * The per-account sync cursor (match-history.md §4.1, §4.3) — the state that makes an hourly loop
 * resumable after a deploy instead of "due" only in a timer that died with the process.
 *
 * `newestMatchStartAt` is a **cheap pre-filter, not the terminator**: the loop stops when it meets a
 * `riotMatchId` it already holds, because Riot's timestamps and ours differ by seconds and a
 * time-only boundary drops or re-fetches games forever (§4.3).
 *
 * History loading (§4.5) keeps nothing here: its progress is per **(team, account)** — see
 * `match_backfill_account` — because a member can be backfilled by two teams and a flag on this
 * globally shared row would let one team's run complete another's.
 */
export const accountSyncs = pgTable('account_sync', {
  riotAccountId: text('riotAccountId')
    .primaryKey()
    .references(() => riotAccounts.id, { onDelete: 'cascade' }),
  lastAttemptAt: timestamp('lastAttemptAt', { withTimezone: true, mode: 'date' }),
  lastSuccessAt: timestamp('lastSuccessAt', { withTimezone: true, mode: 'date' }),
  newestMatchStartAt: timestamp('newestMatchStartAt', { withTimezone: true, mode: 'date' }),
  /** Consecutive failures drive the back-off; a success resets it to 0, it never ratchets. */
  consecutiveFailures: integer('consecutiveFailures').notNull().default(0),
  lastError: text('lastError'),
})

/**
 * One observed rank change for an account and queue (rank-history.md §2).
 *
 * Change-only and kept forever: idle refreshes write nothing, and a queue that changed writes one
 * row even while the others stay put. Null tier/division/lp is the unranked state, so the chart
 * can break its line instead of drawing a fake zero.
 */
export const rankHistory = pgTable(
  'rank_history',
  {
    id: text('id').primaryKey(),
    riotAccountId: text('riotAccountId')
      .notNull()
      .references(() => riotAccounts.id, { onDelete: 'cascade' }),
    queue: text('queue', { enum: QUEUES }).notNull(),
    tier: text('tier', { enum: TIERS }),
    division: text('division', { enum: DIVISIONS }),
    lp: integer('lp'),
    recordedAt: timestamp('recordedAt', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [
    index('rank_history_riotAccountId_queue_recordedAt_idx').on(
      table.riotAccountId,
      table.queue,
      table.recordedAt.desc(),
    ),
    enumCheck('rank_history_queue_check', table.queue, QUEUES),
    enumCheck('rank_history_tier_check', table.tier, TIERS),
    enumCheck('rank_history_division_check', table.division, DIVISIONS),
  ],
)

/**
 * A team the club has played or will play (§3 of matchdays.md). A row, not a string: "view past
 * matches against another team" is then a `WHERE`, and the name is typed once. `note` is the
 * accumulating scouting knowledge (§9) — it lives with the opponent so it is there next time.
 */
// The fold the code and the index must share: "Anes" and "anes " are one team (§3). `E'…'` because
// `standard_conforming_strings` makes a plain '\t' literal a backslash, not a tab — the escape form
// is what turns these into real whitespace characters.
const OPPONENT_FOLD_WHITESPACE = sql.raw("E' \\t\\n\\r'")

export const opponents = pgTable(
  'opponent',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    note: text('note'),
    /**
     * The opponent's op.gg multisearch link, stored **verbatim** (§5.1). It lives with the opponent,
     * not with one matchday, because it is knowledge about the *team*: pasting it once means the next
     * scrim against them has it already, and the import box collapses to this link (§9).
     */
    multisearchUrl: text('multisearchUrl'),
    createdAt: createdAt.notNull(),
  },
  (table) => [
    // "Anes" and "anes " are one team (§3): case *and* surrounding whitespace are folded, so two
    // members creating a matchday against the same opponent in the same evening cannot fork the name.
    uniqueIndex('opponent_teamId_name_lower_idx').on(
      table.teamId,
      sql`lower(btrim(${table.name}, ${OPPONENT_FOLD_WHITESPACE}))`,
    ),
  ],
)

/**
 * One matchday: a fixture, not a Riot game (§2). Everything here is typed by hand — the manual
 * path is the product and stays alone (§2.1). No `score` column, ever: the score is derived from
 * `match_game` rows (§4), and a denormalized copy would go stale the moment a game row is corrected.
 */
export const matchdays = pgTable(
  'matchday',
  {
    id: text('id').primaryKey(),
    teamId: text('teamId')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    opponentId: text('opponentId')
      .notNull()
      .references(() => opponents.id, { onDelete: 'restrict' }),
    type: text('type', { enum: MATCHDAY_TYPES }).notNull(),
    /** required when type = 'other' — leagues come and go, the enum should not (§3) */
    typeLabel: text('typeLabel'),
    /** wall clock, not an instant (§7): "19:00 on the 17th" is a statement about local time */
    playDate: date('playDate').notNull(),
    startMinute: integer('startMinute').notNull(),
    bestOf: integer('bestOf').notNull(),
    status: text('status', { enum: MATCHDAY_STATUSES }).notNull().default('scheduled'),
    /** stored verbatim, never re-built (§5.1): a re-built URL is a guess about a third party's format */
    multisearchUrl: text('multisearchUrl'),
    draftUrl: text('draftUrl'),
    /** this day only (§9); knowledge that outlives the match belongs on `opponent.note` */
    note: text('note'),
    /** set-null, not cascade: a person leaving must not take a matchday and its VODs with them (§12) */
    createdBy: text('createdBy').references(() => user.id, { onDelete: 'set null' }),
    createdAt: createdAt.notNull(),
    updatedAt: updatedAt.notNull(),
  },
  (table) => [
    index('matchday_teamId_playDate_idx').on(table.teamId, table.playDate),
    enumCheck('matchday_type_check', table.type, MATCHDAY_TYPES),
    enumCheck('matchday_status_check', table.status, MATCHDAY_STATUSES),
    check(
      'matchday_startMinute_check',
      sql`${table.startMinute} >= 0 and ${table.startMinute} <= 1440`,
    ),
    check('matchday_bestOf_check', sql`${table.bestOf} in (1, 2, 3, 4, 5, 7)`),
    check(
      'matchday_other_needs_label_check',
      sql`${table.type} <> 'other' or ${table.typeLabel} is not null`,
    ),
  ],
)

/**
 * One game of a matchday, 1..bestOf. `result` NULL means "not recorded yet" — distinct from any
 * value, and distinct from "no row yet" (§4). `riotMatchId` is optional enrichment, expected NULL
 * for most rows forever (§2.1) — deliberately not a foreign key: match-history rows can be manual
 * too, and an FK would force a data-quality rule the doc explicitly does not want.
 */
export const matchGames = pgTable(
  'match_game',
  {
    id: text('id').primaryKey(),
    matchId: text('matchId')
      .notNull()
      .references(() => matchdays.id, { onDelete: 'cascade' }),
    idx: integer('idx').notNull(),
    result: text('result', { enum: GAME_RESULTS }),
    side: text('side', { enum: GAME_SIDES }),
    vodUrl: text('vodUrl'),
    /** timestamps live here as free text ("19:42 first blood") — a structured timeline is match-history's business (§8.3) */
    vodNote: text('vodNote'),
    riotMatchId: text('riotMatchId'),
    resultSource: text('resultSource', { enum: RESULT_SOURCES }).notNull().default('manual'),
    /** typed-in results have an owner (§2.1): a wrong score on the archive page has a person to ask */
    recordedBy: text('recordedBy').references(() => user.id, { onDelete: 'set null' }),
    recordedAt: timestamp('recordedAt', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    // two people adding "Game 3" at the same time collide here; the loser gets a 409 (§12)
    unique('match_game_matchId_idx_idx').on(table.matchId, table.idx),
    enumCheck('match_game_result_check', table.result, GAME_RESULTS),
    enumCheck('match_game_side_check', table.side, GAME_SIDES),
    enumCheck('match_game_resultSource_check', table.resultSource, RESULT_SOURCES),
  ],
)

/**
 * One enemy account on one matchday — per match, not per opponent: rosters change between weeks,
 * and a matchday's scouting must reflect who actually played (§3). `ignored` hides a row (a coach's
 * account, a smurf in the link) without losing it (§5.4).
 */
export const enemyPlayers = pgTable(
  'enemy_player',
  {
    id: text('id').primaryKey(),
    matchId: text('matchId')
      .notNull()
      .references(() => matchdays.id, { onDelete: 'cascade' }),
    /** ROLES order is the render order (§6); NULL = unassigned */
    position: text('position', { enum: ROLES }),
    kind: text('kind', { enum: ENEMY_KINDS }).notNull().default('player'),
    /** NULL allowed only for a coach (§6.1) — a player row without a Riot ID would render dead links */
    gameName: text('gameName'),
    tagLine: text('tagLine'),
    ignored: boolean('ignored').notNull().default(false),
  },
  (table) => [
    enumCheck('enemy_player_position_check', table.position, ROLES),
    enumCheck('enemy_player_kind_check', table.kind, ENEMY_KINDS),
    check(
      'enemy_player_coach_no_position_check',
      sql`${table.kind} <> 'coach' or ${table.position} is null`,
    ),
    check(
      'enemy_player_player_needs_account_check',
      sql`${table.kind} = 'coach' or (${table.gameName} is not null and ${table.tagLine} is not null)`,
    ),
  ],
)

export type UserRow = typeof user.$inferSelect
export type ProfileRow = typeof profile.$inferSelect
export type RosterEntryRow = typeof rosterEntries.$inferSelect
export type RiotAccountRow = typeof riotAccounts.$inferSelect
export type InviteRow = typeof invites.$inferSelect
export type WeekRow = typeof weeks.$inferSelect
export type AnswerRow = typeof answers.$inferSelect
export type AvailabilityRow = typeof availability.$inferSelect
export type AvailabilityTemplateRow = typeof availabilityTemplates.$inferSelect
export type PoolRow = typeof pools.$inferSelect
export type PoolEntryRow = typeof poolEntries.$inferSelect
export type ChampionRow = typeof champions.$inferSelect
export type ChampionPatchRow = typeof championPatches.$inferSelect
export type MatchRow = typeof matches.$inferSelect
export type MatchParticipantRow = typeof matchParticipants.$inferSelect
export type MatchAnnotationRow = typeof matchAnnotations.$inferSelect
export type MatchSkipRow = typeof matchSkips.$inferSelect
export type MatchRefreshRow = typeof matchRefreshes.$inferSelect
export type MatchBackfillRow = typeof matchBackfills.$inferSelect
export type MatchBackfillAccountRow = typeof matchBackfillAccounts.$inferSelect
export type TournamentRow = typeof tournaments.$inferSelect
export type TournamentCodeRow = typeof tournamentCodes.$inferSelect
export type TournamentGameRow = typeof tournamentGames.$inferSelect
export type AccountSyncRow = typeof accountSyncs.$inferSelect
export type RankHistoryRow = typeof rankHistory.$inferSelect
export type OpponentRow = typeof opponents.$inferSelect
export type MatchdayRow = typeof matchdays.$inferSelect
export type MatchGameRow = typeof matchGames.$inferSelect
export type EnemyPlayerRow = typeof enemyPlayers.$inferSelect
