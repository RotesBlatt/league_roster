import { describe, expect, test } from 'bun:test'
import { manualRefreshState, REFRESH_COOLDOWN_MINUTES } from '../src/match-refresh.ts'

/**
 * "May this team press refresh now?" — match-history.md §4.6.
 *
 * The cooldown is **per team**, not per user or per account: the thing being protected is one
 * shared Riot budget and one shared dataset, so five members clicking in turn must not buy five
 * refreshes. The rule is a pure function for the same reason every other rule in this codebase is —
 * the route can then be tested at the boundary without a stopwatch, and the UI's countdown and the
 * server's refusal cannot disagree about when it ends.
 *
 * Two answers, and the second is the honest one: the server enforces, the disabled button is a hint.
 */

const T0 = new Date('2026-11-27T12:00:00Z')
const MINUTE = 60_000
const COOLDOWN = REFRESH_COOLDOWN_MINUTES * MINUTE

const at = (ms: number) => new Date(T0.getTime() + ms)

describe('manualRefreshState', () => {
  test('a team that never refreshed may refresh', () => {
    expect(manualRefreshState(null, T0)).toEqual({ allowed: true })
  })

  test('ten minutes is the default, and it is a number rather than a vibe', () => {
    expect(REFRESH_COOLDOWN_MINUTES).toBe(10)
  })

  test('at the end of the cooldown it is allowed — the boundary is inclusive', () => {
    expect(manualRefreshState(T0, at(COOLDOWN))).toEqual({ allowed: true })
    expect(manualRefreshState(T0, at(COOLDOWN + 1))).toEqual({ allowed: true })
  })

  test('one millisecond early it is refused, and says how long', () => {
    const state = manualRefreshState(T0, at(COOLDOWN - 1))

    expect(state).toEqual({ allowed: false, retryAfterSeconds: 1 })
  })

  test('halfway through, the answer counts down rather than repeating the whole cooldown', () => {
    expect(manualRefreshState(T0, at(COOLDOWN / 2))).toEqual({
      allowed: false,
      retryAfterSeconds: 300,
    })
  })

  test('the wait is never 0 — "try again in 0 seconds" is a loop with extra steps', () => {
    const state = manualRefreshState(T0, at(COOLDOWN - 999))

    if (state.allowed) throw new Error('expected a refusal')
    expect(state.retryAfterSeconds).toBeGreaterThanOrEqual(1)
  })

  test('a clock slightly behind the last refresh is refused for at most one cooldown', () => {
    // server skew must not turn "just clicked" into "wait an hour", nor into "go ahead"
    const state = manualRefreshState(T0, at(-5 * MINUTE))

    expect(state).toEqual({ allowed: false, retryAfterSeconds: REFRESH_COOLDOWN_MINUTES * 60 })
  })

  test('a different cooldown changes the answer, because it is a parameter and not a constant', () => {
    const fiveMinutes = 5 * MINUTE

    expect(manualRefreshState(T0, at(fiveMinutes), 5)).toEqual({ allowed: true })
    expect(manualRefreshState(T0, at(fiveMinutes), 10)).toEqual({
      allowed: false,
      retryAfterSeconds: 300,
    })
  })
})
