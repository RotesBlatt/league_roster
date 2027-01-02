import type { PlannerWeekDto } from '@lol/api/schema-types'
import { Button, Group, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { m } from '@paraglide/messages.js'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useResetWindow, useSetNoPractice, useSkipWindow } from '../../api/hooks.ts'
import { currentWeekStart, isoWeekNumber, weekRange } from '../../lib/planner/planner.ts'
import { SectionLabel } from '../ui/SectionLabel.tsx'
import { Tag } from '../ui/Tag.tsx'
import styles from './PlannerPage.module.css'

/**
 * The captain's card in the side column (§5, §12.11): the window moves and the week's no-practice
 * statement, beside the rest of the week's state. Skip is team state — it moves the window for
 * everyone, and the server, not this component, decides whether a click was allowed. A refusal (the
 * cap, or "already on this week") is shown as the sentence the API sent.
 */
export function CaptainCard({
  slug,
  week,
  windowStart,
  today,
}: {
  slug: string
  week: PlannerWeekDto
  windowStart: string
  today: string
}) {
  const skip = useSkipWindow(slug)
  const reset = useResetWindow(slug)
  const setNoPractice = useSetNoPractice(slug)

  const refuse = (error: Error) => notifications.show({ message: error.message, color: 'orange' })
  const atThisWeek = currentWeekStart(today) === windowStart

  return (
    <section className={styles.sideCard}>
      <SectionLabel as="div" className={styles.cardLabel}>
        {m.planner_captain()}
      </SectionLabel>
      <Stack gap={8}>
        <Group gap="xs" align="center" wrap="wrap">
          <Tag tone="gold" shape="marker">
            {m.planner_captain_only()}
          </Tag>
          <Text size="sm" fw={500}>
            {m.planner_planning_week({
              range: weekRange(windowStart),
              week: isoWeekNumber(windowStart),
            })}
          </Text>
        </Group>
        <Group gap="xs" wrap="wrap">
          <Button
            size="xs"
            variant="default"
            leftSection={<IconChevronLeft size={14} />}
            onClick={() => skip.mutate(-1, { onError: refuse })}
            loading={skip.isPending}
          >
            {m.planner_earlier_week()}
          </Button>
          <Button
            size="xs"
            variant="default"
            rightSection={<IconChevronRight size={14} />}
            onClick={() => skip.mutate(1, { onError: refuse })}
            loading={skip.isPending}
          >
            {m.planner_later_week()}
          </Button>
          <Button
            size="xs"
            variant="default"
            onClick={() => reset.mutate(undefined, { onError: refuse })}
            loading={reset.isPending}
            disabled={atThisWeek}
          >
            {m.planner_back_to_this_week()}
          </Button>
        </Group>
        <Button
          size="xs"
          variant="default"
          loading={setNoPractice.isPending}
          onClick={() =>
            setNoPractice.mutate(
              { startsOn: week.startsOn, noPractice: !week.noPractice },
              { onError: refuse },
            )
          }
        >
          {week.noPractice ? m.planner_clear_no_practice() : m.planner_mark_no_practice()}
        </Button>
        <p className={styles.noteText}>{m.planner_captain_note()}</p>
      </Stack>
    </section>
  )
}
