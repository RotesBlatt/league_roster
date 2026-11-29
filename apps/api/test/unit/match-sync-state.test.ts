import { describe, expect, test } from 'bun:test'
import {
  firstSyncFloor,
  isAccountFailure,
  isDue,
  isStalePuuid,
  isUnreadable,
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

describe('isStalePuuid', () => {
  test('a bad_request is a stale identity we can re-resolve, not a dead account', () => {
    expect(isStalePuuid({ kind: 'bad_request' })).toBe(true)
  })

  test('not_found is not repairable by looking the label up again', () => {
    expect(isStalePuuid({ kind: 'not_found' })).toBe(false)
  })

  test('our failures are not identity problems at all', () => {
    expect(isStalePuuid({ kind: 'rate_limited', retryAfterSeconds: null })).toBe(false)
    expect(isStalePuuid({ kind: 'forbidden' })).toBe(false)
    expect(isStalePuuid({ kind: 'timeout' })).toBe(false)
  })
})

describe('isUnreadable', () => {
  test('the kinds that blame the account leave it unreadable — the UI must offer a re-add', () => {
    expect(isUnreadable('bad_request')).toBe(true)
    expect(isUnreadable('not_found')).toBe(true)
  })

  test('our failures do not make the account unreadable — a dead key is not the player’s problem', () => {
    expect(isUnreadable('rate_limited')).toBe(false)
    expect(isUnreadable('forbidden')).toBe(false)
    expect(isUnreadable('timeout')).toBe(false)
    expect(isUnreadable('unavailable')).toBe(false)
  })

  test('never failed is readable', () => {
    expect(isUnreadable(null)).toBe(false)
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

/**
 * Where a first sync starts (match-history.md §4.5).
 *
 * `null` used to mean "no floor", and Riot answered that with its **newest hundred games**. Observed
 * for real on 2026-11-29: re-adding an account created a fresh `riot_account` with no `account_sync`
 * row, so the very next tick imported **eleven months** — 94 games in one cycle, from a request that
 * wanted twenty. The floor is therefore the account's own age, and `since: null` survives only where
 * it is meant: inside the backfill, which asks for history on purpose.
 */
describe('firstSyncFloor', () => {
  const createdAt = new Date('2026-11-21T20:59:16.876Z')

  test('a brand-new account starts at its own creation, not at the newest game', () => {
    expect(firstSyncFloor(null, createdAt)).toBe(createdAt)
  })

  test('once there is a cursor, the cursor wins — the account age must not re-import', () => {
    const cursor = new Date('2026-11-29T13:08:14.075Z')

    expect(firstSyncFloor(cursor, createdAt)).toBe(cursor)
  })
})
