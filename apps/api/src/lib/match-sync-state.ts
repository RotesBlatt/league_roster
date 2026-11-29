import type { Platform } from '@lol/shared'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import {
  accountSyncs,
  matches,
  matchParticipants,
  memberships,
  riotAccounts,
} from '../db/schema.ts'
import type { RiotError } from '../riot/mappers.ts'

/**
 * The `account_sync` state machine (match-history.md §4.1, §4.3, §5): *which* account is walked now,
 * and what one walk leaves behind.
 *
 * Two rules, both plain functions, so the query and the arithmetic cannot disagree:
 *
 * - `retryDelayMs` — how long a broken account waits. Hourly stays hourly for a transient failure;
 *   from the third consecutive failure it doubles, capped, because the fix is usually ours and an
 *   account must not be forgotten forever.
 * - `isDue` — whether that wait has passed.
 *
 * `dueAccounts` deliberately selects the rows and filters them **in JS through those functions**
 * rather than restating the back-off as SQL. Expressing one rule twice is exactly what
 * quick-wins.md B2 was: it is right on the day it is written and drifts silently afterwards. The
 * roster is tens of accounts; filtering in memory costs nothing and cannot disagree with the rule.
 */

/** The hourly floor is a product decision, so it is named rather than buried in a call site (§10.9). */
export const SYNC_INTERVAL_MS = 60 * 60_000

/** The first failures are not worth backing off for: a timeout or a 500 is usually gone next hour. */
const BACKOFF_AFTER = 3

/** 2^4 = 16 hours at the cap. Long enough to stop hammering, short enough to notice a fix. */
const BACKOFF_MAX_DOUBLINGS = 4

export function retryDelayMs(consecutiveFailures: number, intervalMs: number): number {
  if (consecutiveFailures < BACKOFF_AFTER) return intervalMs

  const doublings = Math.min(consecutiveFailures - BACKOFF_AFTER + 1, BACKOFF_MAX_DOUBLINGS)
  return intervalMs * 2 ** doublings
}

/** The two columns that decide "due" — a subset of `account_sync`, so a test can build one. */
export type SyncState = {
  lastAttemptAt: Date | null
  consecutiveFailures: number
}

export function isDue(state: SyncState, now: Date, intervalMs: number = SYNC_INTERVAL_MS): boolean {
  // never attempted: the first cycle after an account is added always covers it
  if (state.lastAttemptAt === null) return true

  return (
    now.getTime() - state.lastAttemptAt.getTime() >=
    retryDelayMs(state.consecutiveFailures, intervalMs)
  )
}

/** Everything one walk needs, straight out of the two tables. */
export type DueAccount = {
  riotAccountId: string
  puuid: string
  platform: Platform
  /**
   * The floor for this walk. **Never `null`** for the periodic sync: a first sync starts at the
   * account's own creation (`firstSyncFloor`), so "from now on" is true.
   */
  since: Date
}

/**
 * Where a periodic walk starts: the cursor, or **the moment the account was added**.
 *
 * The second half is a bug fix, not a default. `null` used to mean "no floor", which Riot answered
 * with its newest hundred games — observed 2026-11-29: re-adding an account created a fresh
 * `riot_account` with no `account_sync` row, and the next tick imported **eleven months**, 94 games
 * in one cycle, for a team that had asked for twenty. §4.5 always said a new account "starts empty
 * and accumulates from now on"; this is what makes that sentence true.
 *
 * `since: null` therefore survives in exactly one place — inside the backfill, which asks for
 * history on purpose and says so (§4.5).
 */
export function firstSyncFloor(newestMatchStartAt: Date | null, accountCreatedAt: Date): Date {
  return newestMatchStartAt ?? accountCreatedAt
}

export type DueAccountsOptions = {
  now?: Date
  intervalMs?: number
  /** A ceiling on one tick's work, so a huge roster cannot run for minutes. */
  limit?: number
}

/**
 * The accounts whose turn it is: `riot_account` rows whose owner is on **some** team right now,
 * left-joined to their state, filtered by `isDue`.
 *
 * **The roster gate is a `where … in (subquery)`, not a join.** A person can be on several teams, so
 * joining `membership` would return their account once per team and sync the same puuid twice in one
 * tick. An `in` subquery cannot duplicate rows, and `membership.userId` is `NOT NULL`, so it has none
 * of `NOT IN`'s null traps. It is also the consent boundary: a person who left every team keeps
 * their stored games (§5.6 — history is a join, not a copy) but stops costing the shared Riot
 * budget, and a returning member resumes from their own cursor.
 *
 * It is **not** a team filter. An account on another team is still due: a `match` row carries no
 * `teamId` (§5.2), so one fetch serves every team that has a player in that game.
 *
 * An **archived** account is never due: removing it stops the fetching exactly as it stops the
 * listing. Its games stay (§5.6) — they are a join, not a copy.
 *
 * The join to `account_sync` is a **left** one on purpose — a freshly added account has no row yet,
 * and an inner join would quietly never sync the accounts people most want to see.
 *
 * Attribution elsewhere in the app deliberately does **not** filter `archivedAt`
 * (`loadTeamAccounts`): an archived account must keep naming its games, which is the whole reason
 * the row survives a removal.
 */
export async function dueAccounts(
  db: Db,
  { now = new Date(), intervalMs = SYNC_INTERVAL_MS, limit = 100 }: DueAccountsOptions = {},
): Promise<DueAccount[]> {
  const rows = await db
    .select({
      riotAccountId: riotAccounts.id,
      puuid: riotAccounts.puuid,
      platform: riotAccounts.platform,
      createdAt: riotAccounts.createdAt,
      lastAttemptAt: accountSyncs.lastAttemptAt,
      consecutiveFailures: accountSyncs.consecutiveFailures,
      newestMatchStartAt: accountSyncs.newestMatchStartAt,
    })
    .from(riotAccounts)
    .leftJoin(accountSyncs, eq(accountSyncs.riotAccountId, riotAccounts.id))
    .where(
      and(
        // archived: removed from the app, so it stops costing the shared budget (§5.6)
        isNull(riotAccounts.archivedAt),
        inArray(
          riotAccounts.userId,
          db
            .select({ userId: memberships.userId })
            .from(memberships)
            .where(eq(memberships.status, 'active')),
        ),
      ),
    )

  return rows
    .filter((row) =>
      isDue(
        {
          lastAttemptAt: row.lastAttemptAt,
          // no row yet → no failures yet
          consecutiveFailures: row.consecutiveFailures ?? 0,
        },
        now,
        intervalMs,
      ),
    )
    .slice(0, limit)
    .map((row) => ({
      riotAccountId: row.riotAccountId,
      puuid: row.puuid,
      // the column is text; a value outside our list is refused by the client (bad_request), not here
      platform: row.platform as Platform,
      // never `null`: a first sync starts where the account does, not at Riot's newest page (§4.5)
      since: firstSyncFloor(row.newestMatchStartAt, row.createdAt),
    }))
}

export type RecordSyncOutcomeInput = {
  riotAccountId: string
  /** `null` is a success. Anything else is recorded, and counted only if it is the account's fault. */
  error: RiotError | null
  /**
   * Whether this failure should back the account off. A 429 or an expired key is about *us*, not
   * about the puuid, so it defers the account without blaming it (§4.2). Injected rather than
   * derived here, so the caller states which error it thinks it has.
   */
  countsAsFailure?: boolean
  now?: Date
}

/**
 * Is this failure about one account, or about us and Riot?
 *
 * A puuid Riot will not list (`not_found`) or a malformed one (`bad_request`) belongs to that
 * account and must count against it. A rate limit, an expired key, an outage or a timeout belongs to
 * the key and the network: blaming the player would back a healthy sync off to sixteen hours because
 * somebody left `RIOT_API_KEY` unset overnight (§4.2).
 */
/**
 * The failure kinds that blame the **account**, not us: a puuid Riot will not list
 * (`not_found`) or cannot decrypt (`bad_request`). Named once, because two rules read them:
 * `isAccountFailure` (who is blamed) and `isUnreadable` (what the UI must say).
 */
const ACCOUNT_FAILURE_KINDS: readonly string[] = ['not_found', 'bad_request']

/**
 * Is this failure about one account, or about us and Riot?
 *
 * A puuid Riot will not list (`not_found`) or a malformed one (`bad_request`) belongs to that
 * account and must count against it. A rate limit, an expired key, an outage or a timeout belongs to
 * the key and the network: blaming the player would back a healthy sync off to sixteen hours because
 * somebody left `RIOT_API_KEY` unset overnight (§4.2).
 */
export function isAccountFailure(error: RiotError): boolean {
  return ACCOUNT_FAILURE_KINDS.includes(error.kind)
}

/**
 * Whether a stored `account_sync.lastError` means **Riot can no longer read this account** — the
 * state B3 leaves behind. The column is text, but the vocabulary is the kinds `isAccountFailure`
 * blames on the account, so the two rules cannot drift; the UI turns this into "re-add it".
 */
export function isUnreadable(lastError: string | null): boolean {
  return lastError !== null && ACCOUNT_FAILURE_KINDS.includes(lastError)
}

/**
 * Is this failure a **stale identity** we can repair, or a broken account?
 *
 * Riot answers `400 Bad Request - Exception decrypting <puuid>` when the puuid we hold no longer
 * belongs to this shard (B3, observed 2026-11-29 on six accounts at once). The Riot ID still
 * resolves — to a *different* puuid — so the walk may re-resolve it once and carry on, instead of
 * writing the account off. `not_found` is deliberately excluded: a puuid Riot will not list at all
 * is not something a lookup by label can repair.
 */
export function isStalePuuid(error: RiotError): boolean {
  return error.kind === 'bad_request'
}

/**
 * What one walk leaves behind.
 *
 * - **Attempted is recorded either way.** A cycle that spent its budget and failed must not look
 *   un-attempted, or the next tick starts it again from the same place immediately.
 * - **A failure never moves the cursor.** The next attempt resumes exactly where this one began;
 *   advancing on a partial walk would silently skip the games that timed out.
 * - **A success recomputes the cursor from the stored rows**, not from what this walk happened to
 *   fetch. "Newest game we hold for this account" is a query, and a value derived from the fetch
 *   would be wrong whenever the newest game was already stored by somebody else's walk (§4.4).
 */
export async function recordSyncOutcome(
  db: Db,
  { riotAccountId, error, countsAsFailure = true, now = new Date() }: RecordSyncOutcomeInput,
): Promise<void> {
  if (error !== null) {
    await db
      .insert(accountSyncs)
      .values({
        riotAccountId,
        lastAttemptAt: now,
        consecutiveFailures: countsAsFailure ? 1 : 0,
        lastError: error.kind,
      })
      .onConflictDoUpdate({
        target: accountSyncs.riotAccountId,
        set: {
          lastAttemptAt: now,
          lastError: error.kind,
          // increments in the database: two walks racing must not both write "1". A deferred
          // failure writes the counter back unchanged instead of dropping the clause, so the
          // statement stays one shape.
          consecutiveFailures: countsAsFailure
            ? sql`${accountSyncs.consecutiveFailures} + 1`
            : sql`${accountSyncs.consecutiveFailures}`,
        },
      })
    return
  }

  const cursor = await newestStoredStart(db, riotAccountId)

  const success = {
    lastAttemptAt: now,
    lastSuccessAt: now,
    consecutiveFailures: 0,
    lastError: null,
  }

  await db
    .insert(accountSyncs)
    .values({
      riotAccountId,
      ...success,
      newestMatchStartAt: cursor,
    })
    .onConflictDoUpdate({
      target: accountSyncs.riotAccountId,
      // `null` means "we hold no games for this account yet", which must not erase a cursor
      set: cursor === null ? success : { ...success, newestMatchStartAt: cursor },
    })
}

/** The newest game we hold for this account — the cursor, derived rather than remembered. */
async function newestStoredStart(db: Db, riotAccountId: string): Promise<Date | null> {
  const rows = await db
    .select({ newest: sql<Date | string | null>`max(${matches.gameStartAt})` })
    .from(matches)
    .innerJoin(matchParticipants, eq(matchParticipants.matchId, matches.id))
    .innerJoin(riotAccounts, eq(riotAccounts.puuid, matchParticipants.puuid))
    .where(eq(riotAccounts.id, riotAccountId))

  const newest = rows[0]?.newest
  if (newest === null || newest === undefined) return null

  return newest instanceof Date ? newest : new Date(newest)
}
