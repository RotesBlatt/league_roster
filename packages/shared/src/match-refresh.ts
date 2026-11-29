/**
 * The manual refresh cooldown (match-history.md §4.6) — one rule, shared by the server and the button.
 *
 * Hourly is the floor, not the ceiling: after a game somebody wants it *now*, so the team gets a
 * **Jetzt aktualisieren** button. What that button spends is the one shared Riot budget, which is
 * why it has a cooldown and why the cooldown is **per team**: five members clicking in turn must not
 * buy five refreshes of the same dataset.
 *
 * The function answers "may this team refresh now, and if not, how long until it may". The route
 * enforces it; the disabled button and its countdown are a courtesy. Putting the rule here rather
 * than in the route is what lets both read the same number — a countdown that disagrees with the
 * server is worse than no countdown.
 */

/**
 * Ten minutes, by the arithmetic in §4.6: one click is ~10–15 requests for a roster of ten, and the
 * hourly cycle already covers the normal case. This is the second click of an impatient trio, not
 * the first.
 */
export const REFRESH_COOLDOWN_MINUTES = 10

export type RefreshState = { allowed: true } | { allowed: false; retryAfterSeconds: number }

/**
 * `lastRefreshAt === null` means the team has never refreshed — always allowed, never a fake date.
 *
 * The boundary is **inclusive**: at exactly the cooldown it is allowed, which is the same convention
 * as `isDue` for the hourly loop, so "due" and "may click" end at the same instant.
 *
 * A clock running slightly behind `lastRefreshAt` (server skew, or a row written by another
 * instance) is capped at one full cooldown: skew must not turn "just clicked" into "wait an hour",
 * and it must never round down to "go ahead".
 */
export function manualRefreshState(
  lastRefreshAt: Date | null,
  now: Date,
  cooldownMinutes: number = REFRESH_COOLDOWN_MINUTES,
): RefreshState {
  if (lastRefreshAt === null) return { allowed: true }

  const cooldownMs = cooldownMinutes * 60_000
  const elapsedMs = now.getTime() - lastRefreshAt.getTime()

  if (elapsedMs >= cooldownMs) return { allowed: true }

  // `min` is the skew clamp; `ceil` keeps the answer from claiming a token that is not there yet
  const remainingMs = Math.min(cooldownMs - elapsedMs, cooldownMs)

  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) }
}
