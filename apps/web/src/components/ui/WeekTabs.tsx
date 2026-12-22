import type { ReactNode } from 'react'
import styles from './WeekTabs.module.css'

export type WeekTabItem = { label: string; value: string; marker?: ReactNode }

/**
 * The console's week tabs (ui-rework.md §11.3): the weeks of the planning window as quiet tabs,
 * the open one carrying the border-and-wash look. Tabs are derived from data — the component only
 * draws what it is handed — and every tab reports its click, so the parent stays the single
 * source of which week is open.
 */
export function WeekTabs({
  value,
  onChange,
  items,
  ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  items: WeekTabItem[]
  ariaLabel?: string
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the tabs are buttons, not a set of form controls — a fieldset would drag its own border and legend into the layout
    <div className={styles.tabs} role="group" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          data-active={String(item.value === value)}
          aria-pressed={item.value === value}
          className={item.value === value ? styles.active : styles.idle}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {item.marker !== undefined && <span className={styles.marker}>{item.marker}</span>}
        </button>
      ))}
    </div>
  )
}
