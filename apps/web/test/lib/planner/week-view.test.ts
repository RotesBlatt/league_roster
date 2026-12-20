import { describe, expect, test } from 'bun:test'
import {
  columnsFor,
  rowHeightFor,
  visibleDays,
  weekdayOf,
} from '../../../src/lib/planner/week-view.ts'

/**
 * The day view's geometry, without React: which day columns the grid renders and how many CSS
 * columns that implies. Kept pure so the frame and the page cannot disagree about the shape — the
 * same rule the roster and admin lists follow (ui-rework.md §9.1).
 */

describe('visibleDays', () => {
  test('week view renders all seven days, Monday first', () => {
    expect(visibleDays('week', 0)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  test('week view ignores the selected day', () => {
    expect(visibleDays('week', 4)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  test('day view renders only the selected day', () => {
    expect(visibleDays('day', 3)).toEqual([3])
  })

  test('day view clamps a selected day outside the week', () => {
    expect(visibleDays('day', 9)).toEqual([6])
    expect(visibleDays('day', -2)).toEqual([0])
  })
})

describe('columnsFor', () => {
  test('a full week is the time gutter plus seven equal columns', () => {
    expect(columnsFor([0, 1, 2, 3, 4, 5, 6])).toBe('46px repeat(7, 1fr)')
  })

  test('a single day is the time gutter plus one column', () => {
    expect(columnsFor([3])).toBe('46px repeat(1, 1fr)')
  })

  test('the column count follows the days given, not a fixed week', () => {
    expect(columnsFor([1, 3, 5])).toBe('46px repeat(3, 1fr)')
  })
})

describe('weekdayOf', () => {
  test('maps a date to its day index, Monday first', () => {
    // 23 Nov 2026 is a Monday, so the day view opens on the team's today, not the browser's
    expect(weekdayOf('2026-11-23')).toBe(0) // Monday
    expect(weekdayOf('2026-11-25')).toBe(2) // Wednesday
    expect(weekdayOf('2026-11-28')).toBe(5) // Saturday
    expect(weekdayOf('2026-11-29')).toBe(6) // Sunday
  })
})

describe('rowHeightFor', () => {
  test('below md the 30-minute rows clear the 28 px tap-target floor', () => {
    // ui-rework.md §5.4: a half-hour cell you paint with a thumb must not sit under the floor
    expect(rowHeightFor(true)).toBeGreaterThanOrEqual(28)
  })

  test('the desktop week keeps its dense 16 px rows', () => {
    expect(rowHeightFor(false)).toBe(16)
  })
})
