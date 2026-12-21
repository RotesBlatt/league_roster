import type { ReactNode } from 'react'
import styles from './MetricCard.module.css'

export const METRIC_ACCENTS = ['violet', 'cyan', 'gold'] as const

export type MetricAccent = (typeof METRIC_ACCENTS)[number]

/**
 * One metric of the strip (ui-rework.md §11.3): flat surface-3, accent icon tile, 10px uppercase
 * label, 24px value, dim meta. No halo, no hairline; the accent is a data attribute so the CSS
 * and the tests read the same source.
 */
export function MetricCard({
  accent = 'violet',
  icon,
  label,
  value,
  meta,
}: {
  accent?: MetricAccent
  icon?: ReactNode
  label: string
  value: ReactNode
  meta?: ReactNode
}) {
  return (
    <div className={styles.card} data-accent={accent}>
      <div className={styles.head}>
        {icon ? (
          <span className={styles.icon} aria-hidden>
            {icon}
          </span>
        ) : null}
        <span className={styles.label}>{label}</span>
      </div>
      <div className={styles.value}>{value}</div>
      {meta ? <div className={styles.meta}>{meta}</div> : null}
    </div>
  )
}
