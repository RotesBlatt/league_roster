import type { PlannerWeekDto } from '@lol/api/schema-types'
import { Group, Text } from '@mantine/core'
import { m } from '@paraglide/messages.js'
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
    <aside className={styles.side} aria-label={m.planner_aside_aria()} data-testid="planner-aside">
      <section className={styles.sideCard}>
        <SectionLabel as="div" className={styles.cardLabel}>
          {m.planner_playable_windows()}
        </SectionLabel>
        {ranked.length === 0 ? (
          <p className={styles.noteText}>{m.planner_aside_empty()}</p>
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
                    {m.planner_window_missing({ names: missingNames(entry, names).join(', ') })}
                  </div>
                )}
              </div>
              <Tag tone="info" shape="chip">
                {m.planner_window_free({ count: entry.count })}
              </Tag>
            </div>
          ))
        )}
      </section>

      <section className={styles.sideCard}>
        <SectionLabel as="div" className={styles.cardLabel}>
          {m.planner_missing_label()}
        </SectionLabel>
        {provisional && <p className={styles.noteText}>{provisional}</p>}
        <Group
          gap={6}
          align="center"
          wrap="wrap"
          role="group"
          aria-label={m.planner_waiting_aria()}
        >
          {stillToAnswer.length === 0 ? (
            <Text size="xs" c="dimmed">
              {m.planner_everyone_answered()}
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
            {m.planner_autosave_label()}
          </SectionLabel>
          <p className={styles.noteText}>{m.planner_autosave_note()}</p>
        </section>
      )}
      {children}
    </aside>
  )
}
