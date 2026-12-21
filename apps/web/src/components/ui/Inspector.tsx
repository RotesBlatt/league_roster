import type { ComponentPropsWithoutRef } from 'react'
import styles from './Inspector.module.css'
import { Panel } from './Panel.tsx'

/**
 * The inspector shell (ui-rework.md §11.3): a surface-2 panel with the block vocabulary —
 * muted uppercase labels and divider-separated blocks. Pages place ghost/danger actions last.
 */
export function Inspector({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  const classes = [styles.inspector, className].filter(Boolean).join(' ')
  return <Panel className={classes} {...props} />
}

export function InspectorLabel({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  const classes = [styles.label, className].filter(Boolean).join(' ')
  return <div className={classes} {...props} />
}

export function InspectorBlock({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  const classes = [styles.block, className].filter(Boolean).join(' ')
  return <div className={classes} {...props} />
}
