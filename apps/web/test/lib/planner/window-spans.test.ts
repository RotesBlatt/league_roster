import { describe, expect, test } from 'bun:test'
import {
  GRID_FROM_MINUTE,
  GRID_TO_MINUTE,
  windowSpans,
} from '../../../src/lib/planner/window-spans.ts'

/**
 * The planner's connected-window geometry, without React (ui-rework.md §11.6 slice 5): which of
 * the visible 30-minute slots a day's playable windows cover, and which of those slots are a
 * window's start, end or middle. The grid reads this so the cyan outline bridges the row gap and
 * reads as one block — the same rule the day-view geometry follows.
 */

/** One window 18:00–20:00 on a 09:00–00:00 grid: slots 18:00…19:30 are playable. */
const EVENING = [{ start: 18 * 60, end: 20 * 60 }]

describe('windowSpans', () => {
  test('a window marks its first slot start, its last slot end, the rest mid', () => {
    const spans = windowSpans(EVENING)
    const playable = spans.filter((span) => span.playable)
    expect(playable).toHaveLength(4) // 18:00, 18:30, 19:00, 19:30
    expect(playable[0]).toEqual({ playable: true, start: true, end: false, mid: false })
    expect(playable[1]).toEqual({ playable: true, start: false, end: false, mid: true })
    expect(playable[2]).toEqual({ playable: true, start: false, end: false, mid: true })
    expect(playable[3]).toEqual({ playable: true, start: false, end: true, mid: false })
  })

  test('a single-cell window is both start and end', () => {
    const spans = windowSpans([{ start: 18 * 60, end: 18 * 60 + 30 }])
    const playable = spans.filter((span) => span.playable)
    expect(playable).toHaveLength(1)
    expect(playable[0]).toEqual({ playable: true, start: true, end: true, mid: false })
  })

  test('touching windows merge into one span with no inner caps', () => {
    const spans = windowSpans([
      { start: 18 * 60, end: 20 * 60 },
      { start: 20 * 60, end: 22 * 60 },
    ])
    const playable = spans.filter((span) => span.playable)
    expect(playable).toHaveLength(8)
    expect(playable[0]?.start).toBe(true)
    expect(playable[3]?.end).toBe(false) // 19:30 is not a cap: 20:00 continues
    expect(playable[4]?.start).toBe(false) // 20:00 is not a cap either
    expect(playable[7]?.end).toBe(true)
  })

  test('a window ending at midnight caps on the last visible slot', () => {
    const spans = windowSpans([{ start: 23 * 60, end: GRID_TO_MINUTE }])
    const playable = spans.filter((span) => span.playable)
    expect(playable).toHaveLength(2) // 23:00, 23:30
    expect(playable[1]).toEqual({ playable: true, start: false, end: true, mid: false })
  })

  test('a window starting before the grid caps on the first visible slot', () => {
    const spans = windowSpans([{ start: 8 * 60, end: 10 * 60 }])
    const playable = spans.filter((span) => span.playable)
    expect(playable[0]).toEqual({ playable: true, start: true, end: false, mid: false })
  })

  test('a window entirely outside the grid paints nothing', () => {
    const spans = windowSpans([{ start: 7 * 60, end: 9 * 60 }])
    expect(spans.every((span) => !span.playable)).toBe(true)
  })

  test('no windows means no playable slots', () => {
    const spans = windowSpans([])
    expect(spans).toHaveLength((GRID_TO_MINUTE - GRID_FROM_MINUTE) / 30)
    expect(spans.every((span) => !span.playable)).toBe(true)
  })

  test('the grid spans 09:00 to 00:00', () => {
    expect(GRID_FROM_MINUTE).toBe(9 * 60)
    expect(GRID_TO_MINUTE).toBe(24 * 60)
  })
})
