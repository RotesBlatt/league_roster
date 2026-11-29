/**
 * The backfill rule (match-history.md §4.5) — how much past a captain may ask for, and whether a
 * request is finished.
 *
 * A new team's games page is empty on day one, so a captain can ask for the last N games of every
 * active member's accounts. That is the one place this feature spends the shared Riot budget by
 * choice rather than by schedule, which is why the number is a **closed set of presets** and not a
 * free-form input: 100 is Riot's `by-puuid/ids` page maximum, so the largest request is exactly one
 * list call per account. Cost stays arithmetic instead of "however long it takes".
 *
 * Both rules are pure and shared by three callers — the route validates, the worker asks whether to
 * keep going, the page renders the progress — because a progress line that disagrees with the
 * worker's own "done" is worse than no progress line (the same argument as `manualRefreshState`).
 */

/**
 * Riot's maximum `count` for a match-id page. Not a preference: it is the shape of
 * `GET /lol/match/v5/matches/by-puuid/{puuid}/ids`, and it is what caps the presets (§4.5).
 */
export const RIOT_MATCH_ID_PAGE_MAX = 100

/**
 * The presets, ascending. Per **account**, not per member — a member with a main and two smurfs gets
 * N each, which is what "all accounts" already means everywhere else (§10.4).
 */
export const BACKFILL_PRESETS = [20, 50, RIOT_MATCH_ID_PAGE_MAX] as const

export type BackfillGames = (typeof BACKFILL_PRESETS)[number]

/**
 * Whether a requested amount is one the worker can serve in a single list call.
 *
 * **No rounding.** A request for 21 is refused rather than served as 20 or 50: silently changing how
 * much of the team's budget gets spent is the kind of guess a captain cannot see and cannot undo.
 */
export function isBackfillGames(value: number): value is BackfillGames {
  return (BACKFILL_PRESETS as readonly number[]).includes(value)
}

/** Just the part of `match_backfill_account` that answers "is this account still owed a walk". */
export type BackfillAccountState = {
  /** `null` means pending — the column the worker itself writes when it finishes an account. */
  doneAt: Date | null
}

export type BackfillProgress = {
  /**
   * `empty` is its own answer on purpose: a team with no accounts must not report a **finished**
   * backfill, because "fertig" over a request that fetched nothing is a lie the UI cannot undo.
   */
  status: 'empty' | 'running' | 'done'
  accounts: number
  finished: number
  /** The worker's own question: how many walks are left. Zero is the only reason to stop. */
  accountsRemaining: number
}

export function backfillProgress(accounts: readonly BackfillAccountState[]): BackfillProgress {
  const finished = accounts.filter((account) => account.doneAt !== null).length

  let status: BackfillProgress['status'] = 'running'
  if (accounts.length === 0) status = 'empty'
  else if (finished === accounts.length) status = 'done'

  return {
    status,
    accounts: accounts.length,
    finished,
    accountsRemaining: accounts.length - finished,
  }
}
