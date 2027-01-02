import { Button, Group, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { m } from '@paraglide/messages.js'
import { useUnlockWeek, useWeek } from '../../api/hooks.ts'
import { SectionLabel } from '../ui/SectionLabel.tsx'
import { Tag } from '../ui/Tag.tsx'
import styles from './PlannerPage.module.css'

/**
 * The captain's says over a past week (§5): reading is open to everyone, writing is not. It sits in
 * the side column with the live week's captain card, because it is the same decision in a different
 * tense — "which weeks am I allowed to touch".
 */
export function PastWeekCaptainCard({ slug, startsOn }: { slug: string; startsOn: string }) {
  const week = useWeek(slug, startsOn)
  const unlock = useUnlockWeek(slug)

  const open = week.data?.unlocked ?? false

  return (
    <section className={styles.sideCard}>
      <SectionLabel as="div" className={styles.cardLabel}>
        {m.planner_captain()}
      </SectionLabel>
      <Stack gap={8} role="group" aria-label={m.planner_past_week_aria()}>
        <Group gap="xs" align="center" wrap="wrap">
          <Tag tone="gold" shape="marker">
            {m.planner_captain_only()}
          </Tag>
          <Text size="sm" fw={500}>
            {open ? m.planner_past_week_open_status() : m.planner_past_week_closed_status()}
          </Text>
        </Group>
        <Group gap="xs" wrap="wrap">
          <Button
            size="xs"
            variant="default"
            loading={unlock.isPending}
            onClick={() =>
              unlock.mutate(
                { startsOn, unlocked: !open },
                {
                  onError: (error: Error) =>
                    notifications.show({ message: error.message, color: 'orange' }),
                },
              )
            }
          >
            {open ? m.planner_close_week() : m.planner_open_for_editing()}
          </Button>
          {open && (
            <Tag tone="primary" shape="chip">
              {m.planner_open_for_edits_tag()}
            </Tag>
          )}
        </Group>
        <p className={styles.noteText}>{m.planner_past_week_note()}</p>
      </Stack>
    </section>
  )
}
