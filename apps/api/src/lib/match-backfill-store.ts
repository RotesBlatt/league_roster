import { type BackfillProgress, backfillProgress } from '@lol/shared'
import { and, eq, isNull } from 'drizzle-orm'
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
  requestedAt: Date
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

  return { ...request, progress: backfillProgress(await accountStates(db, teamId)) }
}

/** `Db` and a transaction handle both satisfy this — the rules must not care which one runs them. */
type Handle = Pick<Db, 'select'>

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
