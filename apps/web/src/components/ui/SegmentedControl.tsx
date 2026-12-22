import styles from './SegmentedControl.module.css'

export type SegmentedItem = { label: string; value: string }

/**
 * The console's segmented control (ui-rework.md §11.3): one choice set, the active segment
 * carries the violet gradient, the rest stay quiet. `data-active` carries the look so tests and
 * styles read the same source, and every segment reports its click — the parent stays the single
 * source of which segment is on.
 */
export function SegmentedControl({
  value,
  onChange,
  items,
  ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  items: SegmentedItem[]
  ariaLabel?: string
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the segments are buttons, not a set of form controls — a fieldset would drag its own border and legend into the layout
    <div className={styles.segmented} role="group" aria-label={ariaLabel}>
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
        </button>
      ))}
    </div>
  )
}
