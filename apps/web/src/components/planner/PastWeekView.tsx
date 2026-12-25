import { Loader, Stack } from '@mantine/core'
import type { ReactNode } from 'react'
import { usePlannerTemplate, useWeek } from '../../api/hooks.ts'
import { PlannerBoard } from './PlannerBoard.tsx'
import { PlayableView } from './PlayableView.tsx'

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
