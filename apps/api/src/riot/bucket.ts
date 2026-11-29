/**
 * The one shared Riot budget (match-history.md §4.2).
 *
 * A development key allows **20 requests/second but only 100 per 2 minutes**, so the binding number
 * is not 20/s — it is ~0.83 req/s *sustained*, and it is shared by every account the loop touches.
 * Two shapes follow from that sentence:
 *
 * - **A token bucket, not a delay per request.** `capacity` covers the 20/s burst ceiling and
 *   `refillPerSecond` enforces the 100/2min, so a page of two calls is instant and the two-hundredth
 *   call of the hour waits — which a fixed `sleep(1200)` between calls would get wrong in both
 *   directions.
 * - **One bucket for the whole process**, injected like `db` and `auth`. Ten accounts each politely
 *   waiting on their own budget still burst ten times over the shared one together.
 *
 * No timers in here on purpose: `take()` answers a decision and the caller sleeps. That keeps the
 * limiter arithmetic (testable with a fake clock) and puts the one `await sleep` in the loop, where
 * it can be cancelled or bounded by the same code that counts requests.
 */

/**
 * The dev-key numbers, as defaults. A production key has its own allowance — re-read it in the
 * portal and pass it in rather than editing constants (riot-api.md §4 makes the same point).
 */
export const DEFAULT_BURST = 20
export const DEFAULT_REFILL_PER_SECOND = 100 / 120

export type BucketDecision = { allowed: true } | { allowed: false; waitMs: number }

export type TokenBucketOptions = {
  /** How many requests may be spent back to back. */
  capacity?: number
  /** Sustained rate. `100 / 120` is the dev key's two-minute allowance as a per-second number. */
  refillPerSecond?: number
  /** Injected so a test can spend two minutes of budget without waiting two minutes. */
  now?: () => number
}

export type TokenBucket = {
  /**
   * Spends one token if there is one. On a refusal, `waitMs` is how long until the next token — the
   * caller sleeps that long and asks again; it is never 0, so a loop cannot spin.
   */
  take(): BucketDecision
  /** Whole tokens available right now, for a log line. Refills before answering. */
  readonly available: number
}

export function createTokenBucket({
  capacity = DEFAULT_BURST,
  refillPerSecond = DEFAULT_REFILL_PER_SECOND,
  now = Date.now,
}: TokenBucketOptions = {}): TokenBucket {
  let tokens = capacity
  let at = now()

  /**
   * Elapsed time is clamped at zero: every real clock can step backwards (NTP, a box waking from
   * sleep), and a negative elapsed must not mint tokens out of nothing.
   */
  function refill(to: number): void {
    const elapsed = Math.max(0, to - at)
    if (elapsed > 0) {
      tokens = Math.min(capacity, tokens + (elapsed / 1000) * refillPerSecond)
      at = to
    }
  }

  return {
    take() {
      refill(now())

      if (tokens >= 1) {
        tokens -= 1
        return { allowed: true }
      }

      // ceil, and floored at 1 ms: "a token in 0 ms" is a busy loop with extra steps
      const waitMs = Math.ceil(((1 - tokens) / refillPerSecond) * 1000)
      return { allowed: false, waitMs: Math.max(1, waitMs) }
    },

    get available() {
      refill(now())
      return Math.floor(tokens)
    },
  }
}
