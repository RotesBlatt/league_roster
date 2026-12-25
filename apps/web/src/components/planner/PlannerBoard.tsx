import type { PlannerTemplateDto, PlannerWeekDto } from '@lol/api/schema-types'
import { Group } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import type { ReactNode } from 'react'
import { useSaveWeek } from '../../api/hooks.ts'
import { daysFromGrid, gridFromDays } from '../../lib/planner/availability-grid.ts'
import { flattenWindows, initialDays } from '../../lib/planner/planner.ts'
import { usePaintGrid } from '../../lib/planner/use-paint-grid.ts'
import { GridEditor } from './GridEditor.tsx'
import { PlannerAside } from './PlannerAside.tsx'
import plannerStyles from './PlannerPage.module.css'

export function PlannerBoard({
  slug,
  week,
  template,
  meId,
  names,
  days,
  side,
}: {
  slug: string
  week: PlannerWeekDto
  template: PlannerTemplateDto
  meId: string
  names: Record<string, string>
  /** The day columns to draw; the day view passes one, the week view none. */
  days?: number[]
  /** Extra cards for the side column (the archive). */
  side?: ReactNode
}) {
  const save = useSaveWeek(slug)
  const paint = usePaintGrid(gridFromDays(initialDays(week, template, meId)))

  const answered = week.answered.includes(meId)

  const onSave = () => {
    // the revision the save is about: anything painted while it was in flight stays dirty
    const revision = paint.revision
    save.mutate(
      { startsOn: week.startsOn, days: daysFromGrid(paint.grid) },
      {
        onSuccess: () => {
          paint.markSaved(revision)
          notifications.show({ message: 'Week saved', color: 'green' })
        },
        onError: (error: Error) => notifications.show({ message: error.message, color: 'red' }),
      },
    )
  }

  return (
    <div className={plannerStyles.layout}>
      <div className={plannerStyles.card}>
        <GridEditor
          label="Your availability"
          startsOn={week.startsOn}
          days={days}
          windows={flattenWindows(week)}
          description={
            answered
              ? 'Your week as saved — repaint to change it.'
              : 'Starting from your regular times. Changes save themselves a moment after you stop.'
          }
          grid={paint.grid}
          onBegin={paint.begin}
          onDrag={paint.drag}
          onEnd={paint.end}
          dirty={paint.dirty}
          revision={paint.revision}
          saving={save.isPending}
          onSave={onSave}
        />
        <Group className={plannerStyles.legend}>
          <span className={plannerStyles.legendItem}>
            <span
              className={`${plannerStyles.legendSwatch} ${plannerStyles.legendFree}`}
              aria-hidden="true"
            />
            my availability
          </span>
          <span className={plannerStyles.legendItem}>
            <span
              className={`${plannerStyles.legendSwatch} ${plannerStyles.legendPlayable}`}
              aria-hidden="true"
            />
            playable window
          </span>
          <span className={plannerStyles.legendItem}>
            <span
              className={`${plannerStyles.legendSwatch} ${plannerStyles.legendEmpty}`}
              aria-hidden="true"
            />
            not free
          </span>
        </Group>
      </div>
      <PlannerAside week={week} names={names} autosave>
        {side}
      </PlannerAside>
    </div>
  )
}
