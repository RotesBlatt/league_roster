import { didCreatedGameTriggerRefresh } from '@lol/shared'
import type { createDb, Db } from '../db/index.ts'
import { tournamentCodes } from '../db/schema.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import { dueRefreshAccounts, refreshAccountSnapshot } from './account-refresh-run.ts'
import type { Logger } from './log/logger.ts'
import { noopLogger } from './log/noop.ts'
import { syncAccount } from './match-sync.ts'
import {
  dueAccounts,
  isAccountFailure,
  recordSyncOutcome,
  SYNC_INTERVAL_MS,
} from './match-sync-state.ts'
import { linkTournamentGames } from './tournament-write.ts'

/**
 * One cycle of the hourly loop (match-history.md §4.1, §4.2, §4.3).
 *
 * ```text
 * if (!pg_try_advisory_lock(MATCH_SYNC)) return   // someone else is cycling: skip, never queue
 * for each due account: walk it, then record the outcome
 *     a failure that is about *us* (429, expired key, outage) → stop the cycle
 *     a failure that is about *this account* (puuid Riot will not list) → carry on
 * ```
 *
 * **The lock is an advisory lock on a reserved connection, not an `isRunning` boolean.** A boolean
 * dies with the process and lies across instances; Postgres releases an advisory lock when the
 * connection drops, so a crash cannot wedge the job. It is `try_`, not `lock`: a second instance
 * should skip this minute, not pile up behind the first one.
 *
 * **`recordSyncOutcome` runs for every account, whatever happened.** A walk that spent its budget
 * and failed must not look un-attempted, or the next tick starts it again from the same place.
 */

/** Its own key, well away from `MIGRATION_LOCK_KEY` (727_001): the two must never exclude each other. */
export const MATCH_SYNC_LOCK_KEY = 727_002

type Client = ReturnType<typeof createDb>['client']

/**
 * Runs `work` while holding the sync lock, or answers `null` if somebody else holds it.
 *
 * The lock lives on a **reserved connection** for the duration: a session-level advisory lock that
 * wandered back into the pool would be released or held by a connection we no longer control.
 */
export async function withMatchSyncLock<T>(
  client: Client,
  work: () => Promise<T>,
): Promise<T | null> {
  const lock = await client.reserve()
  let acquired = false

  try {
    // the generic is the row **array** type; without `as locked` the column is named
    // `pg_try_advisory_lock`, `rows[0].locked` is `undefined`, and an acquired lock silently reads
    // as unacquired — which is a wedge, not a no-op, because Postgres has already taken the key.
    const rows = await lock<
      { locked: boolean }[]
    >`select pg_try_advisory_lock(${MATCH_SYNC_LOCK_KEY}) as locked`
    acquired = rows[0]?.locked === true
    if (!acquired) return null

    return await work()
  } finally {
    // `finally`, not a nested try: an early return after acquiring would otherwise leave the lock
    // on a connection that then goes back to the pool, wedging every later attempt.
    if (acquired) await lock`select pg_advisory_unlock(${MATCH_SYNC_LOCK_KEY})`
    lock.release()
  }
}

export type MatchSyncTickInput = {
  db: Db
  /** The postgres-js handle — the lock needs a connection it can hold for the whole cycle. */
  client: Client
  riot: RiotClient
  bucket: TokenBucket
  now?: Date
  intervalMs?: number
  /** Ceilings, so one tick cannot run for minutes on a large roster. */
  limit?: number
  pageSize?: number
  maxPages?: number
  marginMs?: number
  logger?: Logger
}

/**
 * `ran: false` is "another instance is cycling" — a normal, expected answer, not an error. It exists
 * as its own shape so a caller cannot mistake it for a cycle that found nothing to do.
 */
export type MatchSyncTickResult =
  | { ran: false }
  | {
      ran: true
      accounts: number
      /** Detail calls spent — the budget, per cycle (§4.2). */
      fetched: number
      created: number
      /** Ids we already held; each one a request that was never made. */
      known: number
      /** Ids on the skip list; likewise never requested. */
      onSkipList: number
      /** Ids Riot listed and refused — written to `match_skip` by the walk. */
      missing: number
      /**
       * Games Riot sent that our schema could not hold. Non-zero means a payload shape we did not
       * predict is being skipped — visible here so a swallowed failure never becomes a silent one (B4).
       */
      unstoreable: number
      /** Requests actually spent this cycle — list pages plus detail calls (§4.2). */
      requests: number
      /** Tournament codes polled this cycle (§4.7). */
      codes: number
      /** Membership links written from those codes. */
      tournamentLinked: number
      /** Codes Riot refused — one per code, never a cycle failure (§4.7 "degrade, never block"). */
      tournamentErrors: number
      /** Set when the cycle stopped early; the account that hit it has its `lastError` recorded. */
      error: RiotError | null
    }

type TickSummary = Extract<MatchSyncTickResult, { ran: true }>

export async function runMatchSyncTick(input: MatchSyncTickInput): Promise<MatchSyncTickResult> {
  const { client, ...rest } = input
  const summary = await withMatchSyncLock(client, () => cycle(rest))

  return summary ?? { ran: false }
}

async function cycle({
  db,
  riot,
  bucket,
  now = new Date(),
  intervalMs = SYNC_INTERVAL_MS,
  limit,
  pageSize,
  maxPages,
  marginMs,
  logger = noopLogger,
}: Omit<MatchSyncTickInput, 'client'>): Promise<TickSummary> {
  const due = await dueAccounts(db, { now, intervalMs, limit })

  const summary: TickSummary = {
    ran: true,
    accounts: 0,
    fetched: 0,
    created: 0,
    known: 0,
    onSkipList: 0,
    missing: 0,
    unstoreable: 0,
    requests: 0,
    codes: 0,
    tournamentLinked: 0,
    tournamentErrors: 0,
    error: null,
  }

  const refreshedThisTick = new Set<string>()

  for (const account of due) {
    const walked = await syncAccount({
      db,
      riot,
      bucket,
      account,
      since: account.since,
      now,
      pageSize,
      maxPages,
      marginMs,
    })

    summary.accounts += 1
    summary.fetched += walked.fetched
    summary.created += walked.created
    summary.known += walked.known
    summary.onSkipList += walked.skipped
    summary.missing += walked.missing.length
    summary.unstoreable += walked.unstoreable
    summary.requests += walked.requests

    const accountFailure = walked.error === null || isAccountFailure(walked.error)

    await recordSyncOutcome(db, {
      riotAccountId: account.riotAccountId,
      error: walked.error,
      // a 429 or an expired key is ours, so it defers the account instead of backing it off
      countsAsFailure: accountFailure,
      now,
    })

    if (walked.error !== null) {
      // the budget is gone or the key is dead: continuing would just spend what is left (§4.2)
      if (!accountFailure) {
        summary.error = walked.error
        return summary
      }

      // a per-account failure is recorded on that account and nothing more — the cycle did not hit
      // an error of its own, so `error` stays null and the summary keeps meaning "stopped early"
    } else if (didCreatedGameTriggerRefresh(walked.createdQueues)) {
      refreshedThisTick.add(account.riotAccountId)
      await refreshAccountSnapshot({
        db,
        riot,
        bucket,
        logger,
        account: {
          riotAccountId: account.riotAccountId,
          puuid: account.puuid,
          platform: account.platform,
        },
        includeLabel: false,
        trigger: 'new_game',
        now,
      })
    }
  }

  /** The daily fallback: every live account whose snapshot is stale, whether or not its walk ran. */
  for (const account of await dueRefreshAccounts(db, now)) {
    if (refreshedThisTick.has(account.riotAccountId)) continue

    await refreshAccountSnapshot({
      db,
      riot,
      bucket,
      logger,
      account,
      includeLabel: true,
      trigger: 'daily',
      now,
    })
  }

  /**
   * Tournament codes, after the accounts (§4.7). One call per known code per cycle rather than one
   * per account, and a code Riot refuses is counted and skipped: a development key that cannot query
   * codes must not turn the whole cycle into a failure.
   */
  const polled = await pollCodes({ db, riot, bucket, now })
  summary.codes = polled.codes
  summary.tournamentLinked = polled.linked
  summary.tournamentErrors = polled.errors

  return summary
}

/** Every recorded code, once. Cheap by design: the join is one request per code. */
async function pollCodes({
  db,
  riot,
  bucket,
  now,
}: {
  db: Db
  riot: RiotClient
  bucket: TokenBucket
  now: Date
}): Promise<{ codes: number; linked: number; errors: number }> {
  const codes = await db
    .select({ code: tournamentCodes.code, tournamentId: tournamentCodes.tournamentId })
    .from(tournamentCodes)

  let linked = 0
  let errors = 0

  for (const row of codes) {
    const result = await linkTournamentGames({
      db,
      riot,
      bucket,
      tournamentId: row.tournamentId,
      code: row.code,
      now,
    })

    if (!result.ok) {
      errors += 1
      continue
    }

    linked += result.linked
  }

  return { codes: codes.length, linked, errors }
}
