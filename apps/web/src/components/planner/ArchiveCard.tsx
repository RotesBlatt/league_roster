import { m } from '@paraglide/messages.js'
import { SectionLabel } from '../ui/SectionLabel.tsx'
import { Select } from '../ui/Select.tsx'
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
        {m.planner_archive()}
      </SectionLabel>
      <Select
        width={210}
        label={m.planner_past_week_select_label()}
        options={[{ value: '', label: m.planner_past_week_option() }, ...pastWeeks]}
        value={pastWeek ?? ''}
        onChange={(value) => onPick(value || null)}
      />
    </section>
  )
}
