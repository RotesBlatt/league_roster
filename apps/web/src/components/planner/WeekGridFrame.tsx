import type { CSSProperties, ReactNode } from 'react'
import { formatMinute, SLOT_MINUTES } from '../../lib/planner/availability-grid.ts'
import { dateOfWeekDay } from '../../lib/planner/planner.ts'
import { columnsFor, rowHeightFor, visibleDays } from '../../lib/planner/week-view.ts'
import { GRID_FROM_MINUTE, GRID_SLOTS } from '../../lib/planner/window-spans.ts'
import { useIsMobile } from '../../lib/ui/mobile.ts'
import styles from './PlannerGrid.module.css'

/**
 * The week grid's chrome — the axis, the day heads, the row gap — shared by the grid you paint and
 * the grid you read.
 *
 * Both are the same week seen from two sides: mine, and everybody's. Drawing that geometry twice
 * would let them drift apart in row height or in where the 18:00 line sits, which silently breaks
 * the one thing the pair is for — reading one against the other. So the frame is here, and each
 * component supplies only what a cell *is*: a button you can press, or a coloured div you can't.
 *
 * The frame paints 09:00 → 00:00 (ui-rework.md §11.3 slice 5): the rows the team actually plays in.
 * The stored day still covers all 24 hours — `index` below stays the absolute cell index, so the
 * paint gestures and the stored intervals never learn about the slice.
 */

export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** `Tue 19:00` — the name of a cell, used for labels, tooltips and test queries alike. */
export function cellName(dayOfWeek: number, minute: number): string {
  return `${DAY_LABELS[dayOfWeek]} ${formatMinute(minute)}`
}

export function WeekGridFrame({
  label,
  startsOn,
  days = visibleDays('week', 0),
  renderCell,
}: {
  label: string
  /** The week's Monday, so each column can be dated (`Mon 23`). Omitted for a standing schedule. */
  startsOn?: string
  /** The day columns to draw; defaults to the whole week. The day view passes a single day. */
  days?: number[]
  renderCell: (cell: {
    dayOfWeek: number
    /** The absolute cell index in the 48-cell day (18…47), so gestures stay unchanged. */
    index: number
    minute: number
    rowHeight: number
  }) => ReactNode
}) {
  const isMobile = useIsMobile()
  const rowHeight = rowHeightFor(isMobile)
  const labelStyle: CSSProperties = { height: rowHeight }

  return (
    // biome-ignore lint/a11y/useSemanticElements: the grid is a group of cells, not a set of form controls — a fieldset would drag its own border and legend into the layout
    <div
      className={styles.grid}
      role="group"
      aria-label={label}
      style={{ gridTemplateColumns: columnsFor(days) }}
    >
      <div />
      {days.map((dayOfWeek) => (
        <div key={DAY_KEYS[dayOfWeek]} className={styles.dayHead}>
          <span className={styles.dayName}>{DAY_LABELS[dayOfWeek]}</span>
          {startsOn && <span className={styles.dayDate}>{dateOfWeekDay(startsOn, dayOfWeek)}</span>}
        </div>
      ))}

      {Array.from({ length: GRID_SLOTS }, (_, slot) => {
        const minute = GRID_FROM_MINUTE + slot * SLOT_MINUTES
        const index = minute / SLOT_MINUTES
        const onTheHour = minute % 60 === 0

        return (
          <div key={minute} className={styles.timeRow}>
            <span className={styles.timeLabel} style={labelStyle}>
              {onTheHour ? formatMinute(minute) : ''}
            </span>
            {days.map((dayOfWeek) => renderCell({ dayOfWeek, index, minute, rowHeight }))}
          </div>
        )
      })}

      {/* the end tick is midnight, not "24:00" — the last row ends there, the day does not */}
      <span className={styles.timeLabelEnd} style={labelStyle}>
        00:00
      </span>
    </div>
  )
}
