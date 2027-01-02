import type { PlannerWeekDto } from '@lol/api/schema-types'
import { MIN_PLAYABLE } from '@lol/shared'
import { Group, Stack, Text } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { formatMinute, SLOT_MINUTES } from '../../lib/planner/availability-grid.ts'
import { flattenWindows } from '../../lib/planner/planner.ts'
import { coverageFromWeek, playableFromWeek } from '../../lib/planner/playable-grid.ts'
import { visibleDays } from '../../lib/planner/week-view.ts'
import { GRID_FROM_MINUTE, type WindowSpan, windowSpans } from '../../lib/planner/window-spans.ts'
import styles from './PlannerGrid.module.css'
import { cellName, WeekGridFrame } from './WeekGridFrame.tsx'

/** Three shades, because four would be a palette nobody learns. `MIN_PLAYABLE` sets the top one. */
type Band = 'none' | 'few' | 'many'

const bandOf = (count: number): Band =>
  count === 0 ? 'none' : count >= MIN_PLAYABLE ? 'many' : 'few'

const BAND_CLASS: Record<Band, string | undefined> = {
  none: styles.bandNone,
  few: styles.bandFew,
  many: styles.bandMany,
}

/** Flat tints for the legend swatches — the same values the cells paint with. */
const BAND_SWATCH: Record<Band, string> = {
  none: 'rgba(120, 140, 200, 0.07)',
  few: 'rgba(124, 58, 237, 0.3)',
  many: 'rgba(124, 58, 237, 0.65)',
}

/**
 * The team's week, read-only: how many people are free in each half hour, and where a playable
 * window sits.
 *
 * It is the twin of `AvailabilityGrid` on purpose — same axis, same rows, same day heads, all from
 * `WeekGridFrame` — and it is deliberately *not* that component with a flag: nothing here takes a
 * pointer event, so the page cannot accidentally let a member paint somebody else's answer (§3:
 * availability is mine).
 *
 * The numbers are `playable-grid.ts`'s; the windows are the API's (`findPlayWindows`). A cell only
 * counts a person when they are free for the whole half hour, which is why the outline, not the
 * shade, is what marks a window: dark means "many free", outlined means "this is a session". The
 * outline is one connected block per window (`window-spans.ts`): side borders on every playable
 * cell, caps on the first and last, and a bridge across the row gap between them.
 */
export function PlayableGrid({
  week,
  label,
  days,
}: {
  week: PlannerWeekDto
  label: string
  /** The day columns to draw; defaults to the whole week. The day view passes a single day. */
  days?: number[]
}) {
  const coverage = coverageFromWeek(week)
  const playable = playableFromWeek(week)
  const windows = flattenWindows(week)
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
      windowSpans(windows.filter((window) => window.dayOfWeek === dayOfWeek)),
    )
  }

  return (
    <Stack gap="xs">
      <WeekGridFrame
        label={label}
        startsOn={week.startsOn}
        days={days}
        renderCell={({ dayOfWeek, index, minute, rowHeight }) => {
          const count = coverage[dayOfWeek]?.[index] ?? 0
          const band = bandOf(count)
          const isWindow = playable[dayOfWeek]?.[index] === true
          const span = isWindow ? spansByDay.get(dayOfWeek)?.[index - firstSlot] : undefined
          const name = cellName(dayOfWeek, minute)
          const freeText =
            count === 0 ? m.planner_cell_nobody_free() : m.planner_window_free({ count })
          const description = `${name}–${formatMinute(minute + SLOT_MINUTES)} · ${freeText}${
            isWindow ? ` · ${m.planner_cell_playable()}` : ''
          }`

          return (
            <div
              // A read-only cell, not a button: it carries a role so its count and window state
              // are announced instead of living only in the title tooltip. Cells with people free
              // can take keyboard focus; empty cells stay in the accessible tree but out of the
              // tab order.
              key={name}
              role="img"
              aria-label={description}
              tabIndex={count > 0 || isWindow ? 0 : undefined}
              data-count={count}
              data-band={band}
              data-playable={isWindow ? 'true' : 'false'}
              data-window-start={span?.start ? 'true' : 'false'}
              data-window-end={span?.end ? 'true' : 'false'}
              data-window-mid={span?.mid ? 'true' : 'false'}
              title={description}
              className={[
                styles.cell,
                BAND_CLASS[band],
                isWindow ? styles.playable : '',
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

      <Group gap="lg">
        <Legend color={BAND_SWATCH.none} text={m.planner_legend_nobody()} />
        <Legend color={BAND_SWATCH.few} text={m.planner_legend_few()} />
        <Legend color={BAND_SWATCH.many} text={m.planner_legend_many()} />
        <Group gap={6} align="center">
          <div
            style={{
              width: 14,
              height: 10,
              border: '2px solid var(--cyan)',
              background: 'rgba(78, 224, 212, 0.11)',
              borderRadius: 4,
            }}
          />
          <Text size="xs" c="dimmed">
            {m.planner_legend_playable()}
          </Text>
        </Group>
      </Group>
    </Stack>
  )
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <Group gap={6} align="center">
      <div style={{ width: 14, height: 10, background: color }} />
      <Text size="xs" c="dimmed">
        {text}
      </Text>
    </Group>
  )
}
