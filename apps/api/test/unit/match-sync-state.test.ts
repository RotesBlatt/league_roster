import { describe, expect, test } from 'bun:test'
import {
  isAccountFailure,
  isDue,
  retryDelayMs,
  SYNC_INTERVAL_MS,
} from '../../src/lib/match-sync-state.ts'

/**
 * When an account is due, and how long a broken one waits (match-history.md §4.1, §5).
 *
 * Both rules are plain functions on purpose: the query that picks due accounts and the back-off that
 * spaces them out must not be two opinions about the same number. `dueAccounts` filters in JS
 * through exactly these functions, so the SQL and the rule cannot drift apart (quick-wins.md B2).
 */

const HOUR = 3_600_000

describe('retryDelayMs', () => {
  test('one or two failures do not delay anything — hourly stays hourly', () => {
    expect(retryDelayMs(0, HOUR)).toBe(HOUR)
    expect(retryDelayMs(1, HOUR)).toBe(HOUR)
    expect(retryDelayMs(2, HOUR)).toBe(HOUR)
  })

  test('from the third consecutive failure it doubles', () => {
    expect(retryDelayMs(3, HOUR)).toBe(2 * HOUR)
    expect(retryDelayMs(4, HOUR)).toBe(4 * HOUR)
    expect(retryDelayMs(5, HOUR)).toBe(8 * HOUR)
  })

  test('it stops doubling — a dead account must not be forgotten forever', () => {
    // 16 hours is the cap: back off, but keep trying, because the fix is usually ours
    expect(retryDelayMs(6, HOUR)).toBe(16 * HOUR)
    expect(retryDelayMs(500, HOUR)).toBe(16 * HOUR)
  })
})

describe('isDue', () => {
  test('an account that has never been attempted is due', () => {
    expect(isDue({ lastAttemptAt: null, consecutiveFailures: 0 }, new Date(0))).toBe(true)
  })

  test('the boundary is inclusive: at the interval it runs, a millisecond early it does not', () => {
    const state = { lastAttemptAt: new Date(0), consecutiveFailures: 0 }

    expect(isDue(state, new Date(HOUR - 1))).toBe(false)
    expect(isDue(state, new Date(HOUR))).toBe(true)
  })

  test('a failing account waits the doubled delay, not the base one', () => {
    const state = { lastAttemptAt: new Date(0), consecutiveFailures: 3 }

    expect(isDue(state, new Date(2 * HOUR - 1))).toBe(false)
    expect(isDue(state, new Date(2 * HOUR))).toBe(true)
  })
})

describe('SYNC_INTERVAL_MS', () => {
  test('hourly is the product decision, named rather than buried in a call site', () => {
    expect(SYNC_INTERVAL_MS).toBe(60 * 60_000)
  })
})

describe('isAccountFailure', () => {
  test("a puuid Riot will not list is that account's problem", () => {
    expect(isAccountFailure({ kind: 'not_found' })).toBe(true)
    expect(isAccountFailure({ kind: 'bad_request' })).toBe(true)
  })

  test("our key, our budget and the network are not that account's problem", () => {
    // backing a healthy player off to sixteen hours because the key expired overnight is the bug
    expect(isAccountFailure({ kind: 'rate_limited', retryAfterSeconds: 30 })).toBe(false)
    expect(isAccountFailure({ kind: 'forbidden' })).toBe(false)
    expect(isAccountFailure({ kind: 'unavailable' })).toBe(false)
    expect(isAccountFailure({ kind: 'timeout' })).toBe(false)
  })
})
