/**
 * The refresh button's copy and its countdown (match-history.md §4.6, §9) — plain functions, no
 * React and no API client.
 *
 * Two things the server cannot decide for the client, and both are why this is a module:
 *
 * - **the countdown ticks locally.** The server says "540 seconds"; the button has to say "9 min",
 *   then "8 min", without a request per second. That arithmetic needs a `now` and a test.
 * - **the label and the "stand" line are copy.** Putting them here means a page test never has to
 *   assert on a string it cannot see the rules for.
 *
 * The disabled button is only a hint (§4.6): the server refuses with `429` regardless, because a
 * countdown the user can bypass by reloading is not a rule.
 */

/** The subset of `GET …/matches/refresh` this module needs. */
export type RefreshStateView = {
  refreshable: boolean
  lastRefreshAt: string | null
  lastOutcome: string | null
  retryAfterSeconds?: number
}

export type RefreshButtonView = {
  disabled: boolean
  /** The button's face: "Refresh now" or "Retry in 7 min". */
  label: string
  /** The line beside it: "Updated 12 min ago" / "Not refreshed yet". */
  stand: string
}

/** Coarse on purpose: a refresh is a minutes-scale action, so seconds past a minute are noise. */
export function formatWait(seconds: number): string {
  // never "in 0 s": the server floors at 1, and a label that says "now" next to a disabled button lies
  const whole = Math.max(1, Math.ceil(seconds))
  if (whole < 60) return `${whole}s`

  return `${Math.ceil(whole / 60)} min`
}

/**
 * How stale the data is, in the words the button shows. `lastRefreshAt` is the *server's* clock, so
 * a client with skew shows a slightly wrong "ago" — far better than a countdown that resets on every
 * page load, which is what a client-side timestamp would give (§9).
 */
export function formatStand(lastRefreshAt: string | null, now: number): string {
  if (lastRefreshAt === null) return 'Not refreshed yet'

  const minutes = Math.floor((now - Date.parse(lastRefreshAt)) / 60_000)

  // negative means the server's clock is ahead of ours; "just now" is the honest reading
  if (minutes < 1) return 'Updated just now'
  if (minutes < 60) return `Updated ${minutes} min ago`

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Updated ${hours} h ago`

  return `Updated ${Math.floor(hours / 24)} d ago`
}

/**
 * What is left of the cooldown right now.
 *
 * `fetchedAt` is when the state was read and `retryAfterSeconds` was true; the difference between
 * `now` and `fetchedAt` is what has been spent since. Both are needed — using `now` alone would
 * restart the countdown, and using the server number alone would freeze it.
 */
export function remainingWait(
  state: RefreshStateView | undefined,
  fetchedAt: number,
  now: number,
): number {
  if (state === undefined || state.refreshable) return 0

  const elapsedSeconds = Math.max(0, (now - fetchedAt) / 1000)
  return Math.max(0, (state.retryAfterSeconds ?? 0) - elapsedSeconds)
}

export function refreshButtonView(
  state: RefreshStateView | undefined,
  fetchedAt: number,
  now: number,
): RefreshButtonView {
  const stand = formatStand(state?.lastRefreshAt ?? null, now)
  const wait = remainingWait(state, fetchedAt, now)

  // unknown state is not a reason to block the button: the server is the rule, this is the hint
  if (state === undefined || state.refreshable || wait <= 0) {
    return { disabled: false, label: 'Refresh now', stand }
  }

  return { disabled: true, label: `Retry in ${formatWait(wait)}`, stand }
}
