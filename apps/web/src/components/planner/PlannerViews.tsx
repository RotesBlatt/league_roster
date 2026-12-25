import type { PlannerTemplateDto, PlannerWeekDto } from '@lol/api/schema-types'
import { Group, Loader, Stack, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import type { ReactNode } from 'react'
import { usePlannerTemplate, useSaveWeek, useWeek } from '../../api/hooks.ts'
import { daysFromGrid, gridFromDays } from '../../lib/planner/availability-grid.ts'
import { flattenWindows, initialDays, isProvisional } from '../../lib/planner/planner.ts'
import { usePaintGrid } from '../../lib/planner/use-paint-grid.ts'
import { Tag } from '../ui/Tag.tsx'
import { GridEditor } from './GridEditor.tsx'
import { PlannerAside } from './PlannerAside.tsx'
import plannerStyles from './PlannerPage.module.css'
import { PlayableGrid } from './PlayableGrid.tsx'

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

/**
 * The team's side of a week: the grid of who is free when, how provisional that is, and the sessions
 * the answers make possible (§6, §9).
 *
 * Shared by the live week's second view and by a read-only past week, because "what was playable
 * then" is the same question as "what is playable now". The ranked list stays: the grid says *when*,
 * the list says *who cannot make it*, and a session is a decision about people.
 */
export function PlayableView({
  week,
  names,
  days,
  side,
}: {
  week: PlannerWeekDto
  names: Record<string, string>
  /** The day columns to draw; the day view passes one, the week view none. */
  days?: number[]
  /** Extra cards for the side column (the archive). */
  side?: ReactNode
}) {
  return (
    <Stack gap="sm">
      <Group gap="sm" role="group" aria-label="Week status">
        <Title order={4}>Playable</Title>
        {isProvisional(week) ? (
          <Tag tone="gold" shape="chip">
            provisional
          </Tag>
        ) : (
          <Tag tone="success" shape="chip">
            complete
          </Tag>
        )}
        {/* The week's own statement sits with its completeness: both answer "what is this week?".
            Writing it is the captain card's business; the read side is the badge. */}
        {week.noPractice && (
          <Tag tone="muted" shape="chip">
            No practice this week
          </Tag>
        )}
      </Group>

      <div className={plannerStyles.layout}>
        <div className={plannerStyles.card}>
          <PlayableGrid week={week} label="Everyone’s availability" days={days} />
        </div>
        <PlannerAside week={week} names={names}>
          {side}
        </PlannerAside>
      </div>
    </Stack>
  )
}

/**
 * One past week (§5): every member may look, the captain may open a finished week for writing.
 *
 * Reading and writing are drawn separately on purpose — visibility is derived from today, so a past
 * week needs no unlocking to be *seen*; `unlockedAt` only decides whether the grid accepts paint.
 * Which week it is, is chosen once, at the top of the page, so the answer appears where the question
 * was asked instead of in a section four scrolls down.
 */
export function PastWeekView({
  slug,
  startsOn,
  windowStart,
  meId,
  names,
  side,
}: {
  slug: string
  startsOn: string
  windowStart: string
  meId: string
  names: Record<string, string>
  /** Extra cards for the side column (the archive). */
  side?: ReactNode
}) {
  const week = useWeek(slug, startsOn)
  const template = usePlannerTemplate(slug)

  const current = week.data
  const open = current?.unlocked ?? false

  if (week.isPending || !current) return <Loader size="xs" />

  return (
    <Stack gap="sm">
      {open && template.data ? (
        <PlannerBoard
          key={`history:${current.startsOn}:${windowStart}`}
          slug={slug}
          week={current}
          template={template.data}
          meId={meId}
          names={names}
          side={side}
        />
      ) : (
        <PlayableView week={current} names={names} side={side} />
      )}
    </Stack>
  )
}
