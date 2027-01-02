import type { PlannerWeekDto } from '@lol/api/schema-types'
import { Group, Text } from '@mantine/core'
import type { ReactNode } from 'react'
import { formatWeekday } from '../../lib/i18n/format.ts'
import { formatMinute } from '../../lib/planner/availability-grid.ts'
import {
  dateOfWeekDay,
  flattenWindows,
  missingNames,
  provisionalText,
} from '../../lib/planner/planner.ts'
import { SectionLabel } from '../ui/SectionLabel.tsx'
import { Tag } from '../ui/Tag.tsx'
import styles from './PlannerPage.module.css'

/**
 * The planner's side column (ui-rework.md §11.3 slice 5): the week's state beside the grid, in
 * two quiet cards — the playable windows and who is missing.
 *
 * It reads the same week the grid paints, and it owns no state: the windows are the API's
 * (`flattenWindows`), the pending names are the week's `unanswered`. Moving this out of the grid's
 * column is the point — answering a week must not move the grid by a line.
 */
export function PlannerAside({
  week,
  names,
  autosave = false,
  children,
}: {
  week: PlannerWeekDto
  names: Record<string, string>
  /** The paint view only: the grid beside this column saves itself, and says so. */
  autosave?: boolean
  /** Extra cards below the week's own ones (archive, captain controls). */
  children?: ReactNode
}) {
  const ranked = flattenWindows(week)
  const stillToAnswer = week.unanswered.map((userId) => ({ userId, name: names[userId] ?? '?' }))
  const provisional = provisionalText(week)

  return (
    <aside className={styles.side} aria-label="Week side panel" data-testid="planner-aside">
      <section className={styles.sideCard}>
        <SectionLabel as="div" className={styles.cardLabel}>
          Playable windows
        </SectionLabel>
        {ranked.length === 0 ? (
          <p className={styles.noteText}>
            No session is possible at four players yet. Paint more time, or wait for the others.
          </p>
        ) : (
          ranked.slice(0, 4).map((entry) => (
            <div key={`${entry.dayOfWeek}-${entry.start}`} className={styles.windowRow}>
              <div>
                <div className={styles.windowDay}>
                  {formatWeekday(entry.dayOfWeek)} {dateOfWeekDay(week.startsOn, entry.dayOfWeek)}
                </div>
                <div className={styles.windowTime}>
                  {formatMinute(entry.start)}–{formatMinute(entry.end)}
                </div>
                {entry.missing.length > 0 && (
                  <div className={styles.windowMissing}>
                    missing: {missingNames(entry, names).join(', ')}
                  </div>
                )}
              </div>
              <Tag tone="info" shape="chip">
                {entry.count} free
              </Tag>
            </div>
          ))
        )}
      </section>

      <section className={styles.sideCard}>
        <SectionLabel as="div" className={styles.cardLabel}>
          Missing
        </SectionLabel>
        {provisional && <p className={styles.noteText}>{provisional}</p>}
        <Group gap={6} align="center" wrap="wrap" role="group" aria-label="Waiting on">
          {stillToAnswer.length === 0 ? (
            <Text size="xs" c="dimmed">
              everyone has answered
            </Text>
          ) : (
            stillToAnswer.map((entry) => (
              <Tag key={entry.userId} tone="muted" shape="chip">
                {entry.name}
              </Tag>
            ))
          )}
        </Group>
      </section>

      {autosave && (
        <section className={styles.sideCard}>
          <SectionLabel as="div" className={styles.cardLabel}>
            Autosave
          </SectionLabel>
          <p className={styles.noteText}>Changes are saved as you paint. No button to press.</p>
        </section>
      )}
      {children}
    </aside>
  )
}
