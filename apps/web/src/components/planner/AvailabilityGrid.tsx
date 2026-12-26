import type { PlayWindow } from '@lol/shared'
import {
  type Cell,
  formatMinute,
  type Grid,
  SLOT_MINUTES,
} from '../../lib/planner/availability-grid.ts'
import { visibleDays } from '../../lib/planner/week-view.ts'
import { GRID_FROM_MINUTE, type WindowSpan, windowSpans } from '../../lib/planner/window-spans.ts'
import styles from './PlannerGrid.module.css'
import { cellName, WeekGridFrame } from './WeekGridFrame.tsx'

/**
 * The painted week: a time axis down the left, one column per day.
 *
 * It owns no state and decides nothing — the gesture rules are `availability-grid.ts`, the state is
 * `use-paint-grid.ts`, and the axis and day heads are `WeekGridFrame` so this cannot drift apart
 * from the read-only team grid that sits beside it.
 *
 * The axis is not decoration: without it the grid is anonymous squares and "which time did I just
 * paint?" has no answer on screen. Every cell carries its exact range as a tooltip.
 */
export function AvailabilityGrid({
  grid,
  label,
  startsOn,
  days,
  windows,
  onBegin,
  onDrag,
  onEnd,
}: {
  grid: Grid
  label: string
  /** The week's Monday, so each column can be dated (`Mon 23`). Omitted for a standing schedule. */
  startsOn?: string
  /** The day columns to draw; defaults to the whole week. The day view passes a single day. */
  days?: number[]
  /**
   * The week's playable windows, so painting shows where the team can actually play. Omitted for a
   * standing schedule, which belongs to no week and outlines nothing.
   */
  windows?: readonly (PlayWindow & { dayOfWeek: number })[]
  onBegin: (cell: Cell) => void
  onDrag: (cell: Cell) => void
  onEnd: () => void
}) {
  const firstSlot = GRID_FROM_MINUTE / SLOT_MINUTES
  // The frame defaults to the whole week; the span map must default the same way or the outline
  // silently disappears whenever the caller leaves `days` out.
  const drawnDays = days ?? visibleDays('week', 0)

  // One span list per drawn day, computed once: the frame calls renderCell per cell, and the
  // outline flags must not be recomputed 210 times a render.
  const spansByDay = new Map<number, WindowSpan[]>()
  for (const dayOfWeek of drawnDays) {
    spansByDay.set(
      dayOfWeek,
      windowSpans((windows ?? []).filter((window) => window.dayOfWeek === dayOfWeek)),
    )
  }

  return (
    <WeekGridFrame
      label={label}
      startsOn={startsOn}
      days={days}
      renderCell={({ dayOfWeek, index, minute, rowHeight }) => {
        const free = grid[dayOfWeek]?.[index] ?? false
        const span = spansByDay.get(dayOfWeek)?.[index - firstSlot]
        const name = cellName(dayOfWeek, minute)
        const description = `${name}–${formatMinute(minute + SLOT_MINUTES)}${
          span?.playable ? ' · playable window' : ''
        }`

        return (
          <button
            key={name}
            type="button"
            aria-pressed={free}
            aria-label={description}
            title={description}
            data-playable={span?.playable ? 'true' : 'false'}
            data-window-start={span?.start ? 'true' : 'false'}
            data-window-end={span?.end ? 'true' : 'false'}
            onPointerDown={() => onBegin({ dayOfWeek, cell: index })}
            onPointerEnter={() => onDrag({ dayOfWeek, cell: index })}
            onPointerUp={onEnd}
            className={[
              styles.cell,
              styles.paintable,
              free ? styles.painted : '',
              span?.playable ? styles.playable : '',
              span?.start ? styles.windowStart : '',
              span?.end ? styles.windowEnd : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ height: rowHeight }}
          />
        )
      }}
    />
  )
}
