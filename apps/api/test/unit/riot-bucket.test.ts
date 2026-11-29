import { describe, expect, test } from 'bun:test'
import { createTokenBucket } from '../../src/riot/bucket.ts'

/**
 * The one shared Riot budget (match-history.md §4.2).
 *
 * The numbers the design rests on: a development key allows **20 requests/second but only 100 per
 * 2 minutes**, so the binding rate is ~0.83 req/s sustained, and the burst ceiling is 20. Two
 * properties follow, and they are the whole reason this is a module with tests rather than a
 * `sleep` in the loop:
 *
 * 1. **Capacity, not just rate.** A full bucket may spend 20 at once; the 21st waits. Without a
 *    capacity the limiter is a per-request delay and a page of two calls still bursts.
 * 2. **Shared, not per account.** Ten accounts each politely waiting on their *own* budget still
 *    burst ten times over the shared one together.
 *
 * The clock is injected, so every test below is arithmetic rather than a `setTimeout`.
 */

/** Drains the bucket, so the next `take()` is a refusal — and returns how many came out. */
function drain(bucket: ReturnType<typeof createTokenBucket>): number {
  let taken = 0
  while (bucket.take().allowed) taken += 1
  return taken
}

describe('createTokenBucket — capacity is a ceiling', () => {
  test('a fresh bucket lends its capacity, then refuses', () => {
    const clock = new FakeClock()
    const bucket = createTokenBucket({ capacity: 20, refillPerSecond: 100 / 120, now: clock.now })

    expect(drain(bucket)).toBe(20)
    expect(bucket.take().allowed).toBe(false)
  })

  test('idling refills only up to capacity, never above it', () => {
    const clock = new FakeClock()
    const bucket = createTokenBucket({ capacity: 20, refillPerSecond: 100 / 120, now: clock.now })

    drain(bucket)
    clock.advance(60 * 60_000) // an hour of nobody asking
    // 3600 s at 0.83/s would be 3000 tokens; the ceiling is still 20
    expect(drain(bucket)).toBe(20)
  })
})

describe('createTokenBucket — the sustained rate', () => {
  test('a refusal says when a token is back, and never "in 0 ms"', () => {
    const clock = new FakeClock()
    const bucket = createTokenBucket({ capacity: 1, refillPerSecond: 100 / 120, now: clock.now })

    bucket.take()
    const refused = bucket.take()

    if (refused.allowed) throw new Error('expected a refusal')
    // 1 / 0.8333 = 1200 ms per token
    expect(refused.waitMs).toBe(1200)

    clock.advance(refused.waitMs)
    expect(bucket.take().allowed).toBe(true)
  })

  test('every refusal waits at least 1 ms — the loop must not spin', () => {
    const clock = new FakeClock()
    const bucket = createTokenBucket({ capacity: 1, refillPerSecond: 10_000, now: clock.now })

    bucket.take()
    const refused = bucket.take()
    if (refused.allowed) throw new Error('expected a refusal')

    expect(refused.waitMs).toBeGreaterThanOrEqual(1)
  })

  test('two minutes of refills is the 100-request budget, not more', () => {
    const clock = new FakeClock()
    const bucket = createTokenBucket({ capacity: 20, refillPerSecond: 100 / 120, now: clock.now })

    drain(bucket)

    // spend the next two minutes exactly as the loop would: take, and on a refusal wait
    let allowed = 0
    while (clock.now() < 120_000) {
      const decision = bucket.take()
      if (decision.allowed) allowed += 1
      else clock.advance(decision.waitMs)
    }

    expect(allowed).toBeLessThanOrEqual(100)
    expect(allowed).toBeGreaterThanOrEqual(95)
  })
})

describe('createTokenBucket — a clock that lies', () => {
  test('time going backwards mints no tokens', () => {
    const clock = new FakeClock()
    const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 100 / 120, now: clock.now })

    drain(bucket)
    clock.advance(-60_000)

    expect(bucket.take().allowed).toBe(false)
  })
})

/** A hand-cranked clock: every assertion above is arithmetic on this number. */
class FakeClock {
  private at = 0

  now = (): number => this.at

  advance(ms: number): void {
    this.at += ms
  }
}
