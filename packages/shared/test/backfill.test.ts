import { describe, expect, test } from 'bun:test'
import {
  BACKFILL_PRESETS,
  backfillProgress,
  isBackfillGames,
  RIOT_MATCH_ID_PAGE_MAX,
} from '../src/backfill.ts'

/**
 * "How much past, and is it finished?" — match-history.md §4.5.
 *
 * Two rules, both pure, because three callers need the same answer and none of them may invent it:
 * the route validates the captain's request, the worker asks whether there is work left, and the page
 * renders the progress. Same argument as `manualRefreshState` (§4.6) — a progress line that disagrees
 * with the worker's "done" is worse than no progress line.
 *
 * The presets are not arbitrary: 100 is Riot's `by-puuid/ids` page maximum, so the largest backfill is
 * exactly **one** list call per account. That is what keeps the cost arithmetic in §4.5 honest instead
 * of "however long it takes".
 */

describe('BACKFILL_PRESETS', () => {
  test('a captain chooses 20, 50 or 100 — nothing in between', () => {
    expect(BACKFILL_PRESETS).toEqual([20, 50, 100])
  })

  test('the largest preset is one Riot page, which is why there is no paging loop', () => {
    expect(Math.max(...BACKFILL_PRESETS)).toBe(RIOT_MATCH_ID_PAGE_MAX)
  })
})

describe('isBackfillGames', () => {
  test('the three presets are accepted', () => {
    for (const games of BACKFILL_PRESETS) expect(isBackfillGames(games)).toBe(true)
  })

  test('a number that is merely close is refused, not rounded', () => {
    // rounding a request is how a captain asks for 100 and gets 20 worth of budget spent on nothing
    for (const games of [0, 1, 19, 21, 49, 51, 99, 101, 1000]) {
      expect(isBackfillGames(games)).toBe(false)
    }
  })

  test('a non-integer or a non-number is refused rather than coerced', () => {
    for (const games of [20.5, Number.NaN, Number.POSITIVE_INFINITY, -20]) {
      expect(isBackfillGames(games)).toBe(false)
    }
  })
})

describe('backfillProgress', () => {
  const finished = { doneAt: new Date('2026-11-29T12:00:00Z') }
  const pending = { doneAt: null }

  test('a team with no accounts is empty, never "done"', () => {
    // "fertig" over a request that fetched nothing is a lie; the route refuses it up front instead
    expect(backfillProgress([])).toEqual({
      status: 'empty',
      accounts: 0,
      finished: 0,
      accountsRemaining: 0,
    })
  })

  test('one of three finished is running, with two accounts left', () => {
    expect(backfillProgress([finished, pending, pending])).toEqual({
      status: 'running',
      accounts: 3,
      finished: 1,
      accountsRemaining: 2,
    })
  })

  test('every account finished is done, and nothing is left to spend', () => {
    expect(backfillProgress([finished, finished])).toEqual({
      status: 'done',
      accounts: 2,
      finished: 2,
      accountsRemaining: 0,
    })
  })

  test('a null doneAt is the only thing that means pending — a date is a date', () => {
    const epoch = { doneAt: new Date(0) }

    expect(backfillProgress([epoch, pending])).toEqual({
      status: 'running',
      accounts: 2,
      finished: 1,
      accountsRemaining: 1,
    })
  })
})
