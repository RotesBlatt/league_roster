import type { ComponentPropsWithoutRef } from 'react'
import styles from './Section.module.css'

/**
 * The micro uppercase section label (ui-rework.md §11.3). Defaults to an inline span for group
 * dividers; pass `as="h2"` for a panel heading or `as="div"` for a block label.
 */
export function SectionLabel({
  as: Component = 'span',
  className,
  ...props
}: ComponentPropsWithoutRef<'span'> & { as?: 'span' | 'div' | 'h2' }) {
  const classes = [styles.sectionLabel, className].filter(Boolean).join(' ')
  return <Component className={classes} {...props} />
}
