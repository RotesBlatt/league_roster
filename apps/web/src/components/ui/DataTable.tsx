import type { ComponentPropsWithoutRef } from 'react'
import styles from './DataTable.module.css'

/**
 * The data-table shell (ui-rework.md §11.3): a flat surface-1 container with the card border and
 * horizontal scroll. Row look lives here — the hover tint rides Mantine's own hover variable, and
 * pages mark the selected row with `data-selected` on its `Tr` for the violet wash + left bar.
 */
export function DataTable({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  const classes = [styles.shell, className].filter(Boolean).join(' ')
  return <div className={classes} {...props} />
}
