import type { ComponentPropsWithoutRef } from 'react'
import styles from './Panel.module.css'

/**
 * The flat surface-2 shell (ui-rework.md §11.3): panels, side cards and the inspector compose
 * from this; it carries the surface only, no layout of its own.
 */
export function Panel({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  const classes = [styles.panel, className].filter(Boolean).join(' ')
  return <div className={classes} {...props} />
}
