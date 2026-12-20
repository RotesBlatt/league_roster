import { describe, expect, test } from 'bun:test'
import { columnsFor, visibleDays } from '../../../src/lib/planner/week-view.ts'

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
