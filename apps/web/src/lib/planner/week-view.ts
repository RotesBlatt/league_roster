import { DAYS_PER_WEEK } from './availability-grid.ts'

/**
 * The day view's geometry, without React (ui-rework.md §9.1): which day columns the grid renders,
 * and how many CSS columns that implies. The week grid and the day view are the same frame drawn
 * over a different set of days, so the shape lives here and both read it — the same rule the roster
 * and admin lists follow, so the two shapes cannot disagree.
 */

/** The time gutter: the leftmost column holding the hour labels, wide enough for "23:00". */
export const GUTTER = 46

/** The planner's two shapes — the whole week, or a single day (the default below `md`). */
export type WeekViewMode = 'week' | 'day'

/**
 * Which day columns the grid renders. Week view draws all seven; day view draws only the selected
 * one. The selected day is clamped into the week, so a stray tab index can never ask for a column
 * that does not exist.
 */
export function visibleDays(mode: WeekViewMode, selectedDay: number): number[] {
  if (mode === 'week') {
    return Array.from({ length: DAYS_PER_WEEK }, (_, dayOfWeek) => dayOfWeek)
  }
  return [Math.min(Math.max(selectedDay, 0), DAYS_PER_WEEK - 1)]
}

/**
 * The grid's `grid-template-columns` for `days`: the time gutter, then one equal column per day.
 * This generalises the week grid's fixed `repeat(7, 1fr)`, so the day view reuses the same frame
 * instead of growing a second one.
 */
export function columnsFor(days: readonly number[]): string {
  return `${GUTTER}px repeat(${days.length}, 1fr)`
}

/**
 * The weekday a `YYYY-MM-DD` date falls on, as the grid indexes days: 0 = Monday … 6 = Sunday. The
 * day view opens on the team's `today`, so this is its starting point — derived from the date the
 * API sent, never the browser's clock, so everybody lands on the same day. Same conversion
 * `currentWeekStart` uses to find the Monday of a week.
 */
export function weekdayOf(today: string): number {
  return (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
}

/**
 * How tall a 30-minute row is. Desktop keeps the dense 16 px — a mouse is precise. Below `md` the
 * cells are painted with a thumb, so they grow to the 28 px tap-target floor (ui-rework.md §5.4;
 * WCAG 2.2 SC 2.5.8's minimum is 24 px). The frame reads this so the paint grid and the read-only
 * grid can never drift apart on row height.
 */
export function rowHeightFor(isMobile: boolean): number {
  return isMobile ? 28 : 16
}
