/**
 * The planner's connected-window geometry, without React (ui-rework.md §11.6 slice 5).
 *
 * The week grid paints 09:00 → 00:00 in 30-minute rows. A day's playable windows (the API's
 * `PlayWindow`s, minutes on the team's wall clock) are overlaid as one connected cyan outline:
 * every playable slot needs to know whether it is a window's start, its end or a middle cell, so
 * the outline can round the caps and bridge the row gap between contiguous slots.
 *
 * The visible grid is a *slice* of the 48-cell day: windows reaching above 09:00 or down to
 * midnight cap on the first/last visible slot, exactly as the prototype's `isPlayable(day, slot ± 1)`
 * does at its array bounds. The data model never learns about this — stored availability stays
 * `[start, end)` in minutes.
 */

/** The grid's first row: 09:00. Rows below it exist in the data but are not painted. */
export const GRID_FROM_MINUTE = 9 * 60

/** The grid's end: midnight. The 00:00 tick after the last row marks it. */
export const GRID_TO_MINUTE = 24 * 60

/** One row is half an hour, the same granularity the API validates. */
const SLOT_MINUTES = 30

/** A visible slot's role in the day's playable windows. */
export type WindowSpan = {
  /** The slot is inside a playable window. */
  playable: boolean
  /** The slot is a window's first visible slot (a window above it does not change this). */
  start: boolean
  /** The slot is a window's last visible slot (a window below it does not change this). */
  end: boolean
  /** The slot is inside a window but neither cap. */
  mid: boolean
}

/** The minutes of the grid's first row, as the slot index the grid renders. */
export const GRID_SLOTS = (GRID_TO_MINUTE - GRID_FROM_MINUTE) / SLOT_MINUTES

const isPlayableAt = (
  windows: readonly { start: number; end: number }[],
  minute: number,
): boolean => windows.some((window) => window.start <= minute && minute < window.end)

/**
 * Per-slot flags for one day, over the visible 09:00–00:00 range. `windows` may be raw
 * `PlayWindow`s (the extra fields are ignored) or plain `{ start, end }` intervals; overlapping or
 * touching windows simply union, so a 20:00 handover between two windows reads as one span.
 */
export function windowSpans(windows: readonly { start: number; end: number }[]): WindowSpan[] {
  const playable: boolean[] = []
  for (let slot = 0; slot < GRID_SLOTS; slot += 1) {
    playable.push(isPlayableAt(windows, GRID_FROM_MINUTE + slot * SLOT_MINUTES))
  }

  return playable.map((isPlay, slot) => {
    if (!isPlay) return { playable: false, start: false, end: false, mid: false }
    // Out-of-range neighbours read as not playable, so a window reaching the grid edge caps there.
    const before = slot > 0 && playable[slot - 1] === true
    const after = slot < playable.length - 1 && playable[slot + 1] === true
    return { playable: true, start: !before, end: !after, mid: before && after }
  })
}
