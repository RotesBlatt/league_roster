import type { ReactNode } from 'react'
import styles from './PageHeader.module.css'

/**
 * The one page header every team page wears (ui-rework.md §11.3): a single h1 at the console
 * title scale, with optional slots for a quiet meta line below it, an accessory beside the title
 * (e.g. the patch chip) and right-side actions. Auth cards keep their own compact titles.
 */
export function PageHeader({
  title,
  meta,
  accessory,
  actions,
  testId,
}: {
  title: string
  meta?: ReactNode
  accessory?: ReactNode
  actions?: ReactNode
  testId?: string
}) {
  return (
    <div className={styles.header} data-testid={testId}>
      <div className={styles.heading}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{title}</h1>
          {accessory}
        </div>
        {meta ? <div className={styles.meta}>{meta}</div> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  )
}
