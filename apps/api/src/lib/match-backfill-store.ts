import { type BackfillProgress, backfillProgress, type Platform } from '@lol/shared'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { matchBackfillAccounts, matchBackfills, memberships, riotAccounts } from '../db/schema.ts'
import { uniqueViolation } from './pg-errors.ts'

/**
 * Starting and reading a team's backfill (match-history.md §4.5).
 *
 * This module owns the **only** write path into `match_backfill` / `match_backfill_account`, and it
 * exists to make one sentence true: **one run per team at a time**. Everything else here is a
 * consequence of that.
 *
 * Two rules are enforced by rows rather than by arithmetic:
 *
 * - **A second start while a run is walking is refused.** The primary key on the team means a second
 *   request cannot exist beside the first, so a double click cannot buy two walks of the same roster.
 *   The refusal is `{ reason: 'running' }`, the same shape the refresh button answers with (§4.6).
 * - **A start after the run finished is a top-up, not a duplicate.** It replaces the request — new
 *   amount, fresh pending rows, counters back to zero — because "load the last 100 instead" is a
 *   legitimate thing to want after seeing 20.
 *
 * The roster is the **team's**: active members with live (non-archived) accounts. Another tenant's
 * member, an archived account and a disabled member cost this request nothing — the same consent
 * boundary `dueAccounts` draws for the hourly loop, drawn per team because this *is* a team action.
 */

export type StartBackfillResult =
  | { ok: true; accounts: number }
  | { ok: false; reason: 'running' | 'no_accounts' }

export type StartBackfillInput = {
  teamId: string
  userId: string
  /** Already validated against `BACKFILL_PRESETS` by the route; the column's CHECK is the backstop. */
  games: number
  /** Injected so `requestedAt` is assertable. */
  now?: Date
}

export async function startBackfill(
  db: Db,
  { teamId, userId, games, now = new Date() }: StartBackfillInput,
): Promise<StartBackfillResult> {
  try {
    return await db.transaction(async (tx) => {
      /**
       * `FOR UPDATE` is doing real work, in the one case a primary key cannot cover: two starts that
       * both read a **finished** run. Without the lock both would see `done`, both would delete and
       * re-insert, and the second would erase the first one's fresh pending rows. Blocked here, the
       * second select re-reads the committed row — now `running` — and refuses.
       */
      const existing = await tx
        .select({ teamId: matchBackfills.teamId })
        .from(matchBackfills)
        .where(eq(matchBackfills.teamId, teamId))
        .for('update')

      if (existing.length > 0) {
        const state = await accountStates(tx, teamId)
        if (backfillProgress(state).status === 'running') return { ok: false, reason: 'running' }
      }

      const accounts = await rosterAccounts(tx, teamId)
      // Nothing to walk. Writing the request anyway would render "fertig" over a run that fetched
      // nothing, which is exactly the lie `backfillProgress`'s `empty` status exists to prevent.
      if (accounts.length === 0) return { ok: false, reason: 'no_accounts' }

      if (existing.length > 0) {
        await tx
          .update(matchBackfills)
          .set({ games, requestedBy: userId, requestedAt: now, requestsSpent: 0, gamesStored: 0 })
          .where(eq(matchBackfills.teamId, teamId))
        // the previous run's rows describe the previous walk; the request row already cascades
        await tx.delete(matchBackfillAccounts).where(eq(matchBackfillAccounts.teamId, teamId))
      } else {
        await tx
          .insert(matchBackfills)
          .values({ teamId, games, requestedBy: userId, requestedAt: now })
      }

      await tx
        .insert(matchBackfillAccounts)
        .values(accounts.map((account) => ({ teamId, riotAccountId: account.id })))

      return { ok: true, accounts: accounts.length }
    })
  } catch (error) {
    /**
     * Both starts saw no row, so neither had anything to lock; the primary key is what separates
     * them. The loser gets the same answer a lock would have given it — "somebody is already on it".
     */
    if (uniqueViolation(error) !== null) return { ok: false, reason: 'running' }
    throw error
  }
}

export type BackfillState = {
  games: number
  /** ISO, not a `Date`: this is what crosses the wire, so the type says so (see `RefreshStateDto`). */
  requestedAt: string
  /** Spend of the current run. Reset on a top-up, so it never reads as lifetime totals. */
  requestsSpent: number
  /** Rows actually inserted — lower than `accounts × games` whenever members shared a game. */
  gamesStored: number
  progress: BackfillProgress
}

/**
 * What the page renders and what the worker asks "is there anything left". One query pair, so the
 * progress line and the worker cannot disagree about when a run is over (§4.5).
 */
export async function loadBackfill(db: Db, teamId: string): Promise<BackfillState | null> {
  const rows = await db
    .select({
      games: matchBackfills.games,
      requestedAt: matchBackfills.requestedAt,
      requestsSpent: matchBackfills.requestsSpent,
      gamesStored: matchBackfills.gamesStored,
    })
    .from(matchBackfills)
    .where(eq(matchBackfills.teamId, teamId))

  const request = rows[0]
  if (!request) return null

  return {
    ...request,
    // the route hands this to JSON, which would turn a Date into a string anyway — say it here
    requestedAt: request.requestedAt.toISOString(),
    progress: backfillProgress(await accountStates(db, teamId)),
  }
}

/** `Db` and a transaction handle both satisfy this — the rules must not care which one runs them. */
type Handle = Pick<Db, 'select' | 'selectDistinct'>

/** The only part of a progress row the rule reads. */
function accountStates(handle: Handle, teamId: string) {
  return handle
    .select({ doneAt: matchBackfillAccounts.doneAt })
    .from(matchBackfillAccounts)
    .where(eq(matchBackfillAccounts.teamId, teamId))
}

/**
 * Every live account of an active member of this team — the exact set of walks a request buys.
 *
 * The join is on `membership` **and** the team, so an account only arrives through this team's
 * roster. A user on two teams contributes one row here, not two: `(teamId, userId)` is unique, so
 * the join cannot duplicate an account.
 */
function rosterAccounts(handle: Handle, teamId: string) {
  return handle
    .select({ id: riotAccounts.id })
    .from(riotAccounts)
    .innerJoin(
      memberships,
      and(eq(memberships.userId, riotAccounts.userId), eq(memberships.teamId, teamId)),
    )
    .where(and(isNull(riotAccounts.archivedAt), eq(memberships.status, 'active')))
}

/** What one pending walk needs: the puuid to list, the platform to list it on. */
export type PendingBackfillAccount = {
  riotAccountId: string
  puuid: string
  platform: Platform
}

/**
 * The next accounts to walk, lowest key first so a resumed chunk cannot starve one account.
 *
 * `ORDER BY riotAccountId` rather than "whatever Postgres returns": a resumable job whose order
 * changes between calls can loop on the same account while another never gets a turn.
 *
 * `platform` is a `text` column, so it is cast here rather than trusted — a value outside our list is
 * refused by the Riot client (`bad_request`), not by this query, exactly as `dueAccounts` does it.
 */
export async function pendingBackfillAccounts(
  handle: Handle,
  teamId: string,
  limit: number,
): Promise<PendingBackfillAccount[]> {
  const rows = await handle
    .select({
      riotAccountId: matchBackfillAccounts.riotAccountId,
      puuid: riotAccounts.puuid,
      platform: riotAccounts.platform,
    })
    .from(matchBackfillAccounts)
    .innerJoin(riotAccounts, eq(riotAccounts.id, matchBackfillAccounts.riotAccountId))
    .where(and(eq(matchBackfillAccounts.teamId, teamId), isNull(matchBackfillAccounts.doneAt)))
    .orderBy(asc(matchBackfillAccounts.riotAccountId))
    .limit(limit)

  return rows.map((row) => ({ ...row, platform: row.platform as Platform }))
}

export type RecordBackfillAccountInput = {
  teamId: string
  riotAccountId: string
  /** Requests the walk spent, including a failed one — spend is recorded on attempt (§4.6). */
  requests: number
  /** Rows actually inserted by this walk. */
  created: number
  /** Whether this account's walk is over for good. See `backfillRetryable` for who decides. */
  finished: boolean
  /** `null` is a clean walk. Anything else keeps the reason visible, even once the account is done. */
  error: string | null
  now?: Date
}

/**
 * The teams a drain should serve: a request exists **and** at least one account is still owed its
 * walk (§4.5).
 *
 * A `selectDistinct` over the join is the whole rule — "is this run over" is not a column, it is
 * whether any row below it is pending, which is the same answer `backfillProgress` gives the page.
 * `ORDER BY` keeps a drain that is limited to three teams from serving the same three forever.
 */
export async function teamsWithRunningBackfill(handle: Handle, limit: number): Promise<string[]> {
  const rows = await handle
    .selectDistinct({ teamId: matchBackfills.teamId })
    .from(matchBackfills)
    .innerJoin(matchBackfillAccounts, eq(matchBackfillAccounts.teamId, matchBackfills.teamId))
    .where(isNull(matchBackfillAccounts.doneAt))
    .orderBy(asc(matchBackfills.teamId))
    .limit(limit)

  return rows.map((row) => row.teamId)
}

/**
 * What one account's walk leaves behind.
 *
 * **`doneAt` follows `finished`, not `error`.** A rate limit leaves the account pending and the run
 * resumable, while a permanent refusal (`bad_request` for a puuid Riot cannot decrypt) marks it done
 * and keeps `lastError` — otherwise the run can never end and every drain retries a broken account
 * forever (§4.5).
 *
 * **Spend is recorded either way**, and incremented in the database: two chunks must not both write
 * `1`, and a failed walk still cost the budget it spent.
 */
export async function recordBackfillAccount(
  db: Db,
  {
    teamId,
    riotAccountId,
    requests,
    created,
    finished,
    error,
    now = new Date(),
  }: RecordBackfillAccountInput,
): Promise<void> {
  await db
    .update(matchBackfillAccounts)
    .set({ lastAttemptAt: now, doneAt: finished ? now : null, lastError: error })
    .where(
      and(
        eq(matchBackfillAccounts.teamId, teamId),
        eq(matchBackfillAccounts.riotAccountId, riotAccountId),
      ),
    )

  await db
    .update(matchBackfills)
    .set({
      requestsSpent: sql`${matchBackfills.requestsSpent} + ${requests}`,
      gamesStored: sql`${matchBackfills.gamesStored} + ${created}`,
    })
    .where(eq(matchBackfills.teamId, teamId))
}
