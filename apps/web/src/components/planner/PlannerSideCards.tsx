import type { PlannerWeekDto } from '@lol/api/schema-types'
import { Button, Group, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import {
  useResetWindow,
  useSetNoPractice,
  useSkipWindow,
  useUnlockWeek,
  useWeek,
} from '../../api/hooks.ts'
import { currentWeekStart, isoWeekNumber, weekRange } from '../../lib/planner/planner.ts'
import { SectionLabel } from '../ui/SectionLabel.tsx'
import { Select } from '../ui/Select.tsx'
import { Tag } from '../ui/Tag.tsx'
import styles from './PlannerPage.module.css'

/**
 * The archive (§5): weeks that have slid out of the two-week window. Derived from the window,
 * loaded only when picked, and read-only unless a captain opens one for writing.
 */
export function ArchiveCard({
  pastWeeks,
  pastWeek,
  onPick,
}: {
  pastWeeks: { value: string; label: string }[]
  pastWeek: string | null
  onPick: (value: string | null) => void
}) {
  return (
    <section className={styles.sideCard}>
      <SectionLabel as="div" className={styles.cardLabel}>
        Archive
      </SectionLabel>
      <Select
        width={210}
        label="Past week"
        options={[{ value: '', label: 'Look at a past week' }, ...pastWeeks]}
        value={pastWeek ?? ''}
        onChange={(value) => onPick(value || null)}
      />
    </section>
  )
}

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
        Captain
      </SectionLabel>
      <Stack gap={8}>
        <Group gap="xs" align="center" wrap="wrap">
          <Tag tone="gold" shape="marker">
            Captain only
          </Tag>
          <Text size="sm" fw={500}>
            Planning {weekRange(windowStart)} · Week {isoWeekNumber(windowStart)}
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
            Earlier week
          </Button>
          <Button
            size="xs"
            variant="default"
            rightSection={<IconChevronRight size={14} />}
            onClick={() => skip.mutate(1, { onError: refuse })}
            loading={skip.isPending}
          >
            Later week
          </Button>
          <Button
            size="xs"
            variant="default"
            onClick={() => reset.mutate(undefined, { onError: refuse })}
            loading={reset.isPending}
            disabled={atThisWeek}
          >
            Back to this week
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
          {week.noPractice ? 'Clear no practice' : 'Mark as no practice'}
        </Button>
        <p className={styles.noteText}>
          Moves the two-week view for the whole team. Nothing is deleted — a week that leaves the
          window stays in History.
        </p>
      </Stack>
    </section>
  )
}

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
