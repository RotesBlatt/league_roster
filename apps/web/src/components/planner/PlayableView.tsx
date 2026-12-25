import type { PlannerWeekDto } from '@lol/api/schema-types'
import { Group, Stack, Title } from '@mantine/core'
import type { ReactNode } from 'react'
import { isProvisional } from '../../lib/planner/planner.ts'
import { Tag } from '../ui/Tag.tsx'
import { PlannerAside } from './PlannerAside.tsx'
import plannerStyles from './PlannerPage.module.css'
import { PlayableGrid } from './PlayableGrid.tsx'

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
