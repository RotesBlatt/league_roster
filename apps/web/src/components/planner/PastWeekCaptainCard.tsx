import { Button, Group, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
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
        Captain
      </SectionLabel>
      <Stack gap={8} role="group" aria-label="Captain controls for a past week">
        <Group gap="xs" align="center" wrap="wrap">
          <Tag tone="gold" shape="marker">
            Captain only
          </Tag>
          <Text size="sm" fw={500}>
            {open ? 'This past week is open for editing' : 'This past week is closed'}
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
            {open ? 'Close week' : 'Open for editing'}
          </Button>
          {open && (
            <Tag tone="primary" shape="chip">
              open for edits
            </Tag>
          )}
        </Group>
        <p className={styles.noteText}>
          Only a captain can reopen a finished week. Reopening lets every member save changes to it
          again; closing it turns the grid back into something everybody can only read.
        </p>
      </Stack>
    </section>
  )
}
