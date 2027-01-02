import type { PlayWindow } from '@lol/shared'
import { Stack, Text } from '@mantine/core'
import { useEffect, useId, useRef } from 'react'
import { setDirty } from '../../lib/i18n/dirty-guard.ts'
import type { Cell, Grid } from '../../lib/planner/availability-grid.ts'
import { AvailabilityGrid } from './AvailabilityGrid.tsx'

/** How long the grid waits after the last change before saving itself. */
export const AUTOSAVE_DELAY_MS = 1500

/**
 * The week grid and its description, once.
 *
 * Two things on this page are the same table: the availability I paint for a week, and the standing
 * times I keep for every week. They differ only in the sentence above them and in what the save
 * writes — so they are rendered by one component.
 *
 * Saving happens on its own after a pause, so the grid needs no controls of its own. The editor
 * owns no state: the grid and the gesture handlers come from `usePaintGrid`, the save mutation from
 * the caller.
 */
export function GridEditor({
  label,
  startsOn,
  description,
  days,
  windows,
  grid,
  onBegin,
  onDrag,
  onEnd,
  dirty,
  revision = 0,
  saving,
  onSave,
}: {
  /** The grid's accessible name: `Your availability` or `Regular times grid`. */
  label: string
  /** The week's Monday when the grid is about one week; omitted for a standing schedule. */
  startsOn?: string
  /** What this grid means, above it. */
  description: string
  /** The day columns to draw; defaults to the whole week. The day view passes a single day. */
  days?: number[]
  /** The week's playable windows, outlined on the grid; omitted for a standing schedule. */
  windows?: readonly (PlayWindow & { dayOfWeek: number })[]
  grid: Grid
  onBegin: (cell: Cell) => void
  onDrag: (cell: Cell) => void
  onEnd: () => void
  dirty: boolean
  /** Counts changes; the autosave timer restarts whenever it moves. */
  revision?: number
  saving: boolean
  onSave: () => void
}) {
  // Latest handler without making the timer restart on every render the page happens to do.
  const onSaveRef = useRef(onSave)
  onSaveRef.current = onSave
  // One autosave per revision: a failed save must not retry in a loop behind the user's back,
  // while the next paint (a new revision) still schedules one.
  const attempted = useRef<number | null>(null)
  // The dirty guard asks whether any editor holds unsaved work before the language switcher
  // navigates away; this instance registers under its own id, and both planner grids render it.
  const owner = useId()

  useEffect(() => {
    setDirty(owner, dirty)
  }, [owner, dirty])

  // Unmounting clears this owner's flag: a grid that is gone cannot hold unsaved work.
  useEffect(() => () => setDirty(owner, false), [owner])

  useEffect(() => {
    if (!dirty || saving || attempted.current === revision) return

    const timer = setTimeout(() => {
      attempted.current = revision
      onSaveRef.current()
    }, AUTOSAVE_DELAY_MS)

    return () => clearTimeout(timer)
  }, [dirty, saving, revision])

  return (
    <Stack gap="lg">
      <Text size="sm" c="dimmed">
        {description}
      </Text>

      <AvailabilityGrid
        grid={grid}
        label={label}
        startsOn={startsOn}
        days={days}
        windows={windows}
        onBegin={onBegin}
        onDrag={onDrag}
        onEnd={onEnd}
      />
    </Stack>
  )
}
