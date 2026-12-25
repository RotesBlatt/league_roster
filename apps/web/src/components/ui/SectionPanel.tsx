import type { ComponentPropsWithoutRef } from 'react'
import { Panel } from './Panel.tsx'
import styles from './Section.module.css'
import { SectionLabel } from './SectionLabel.tsx'

/**
 * A flat console Panel with the shared padding and an optional micro label heading
 * (ui-rework.md §11.3). Pages compose their sections from this instead of re-declaring the same
 * panel padding and label typography.
 */
export function SectionPanel({
  label,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<'div'> & { label?: string }) {
  const classes = [styles.panel, className].filter(Boolean).join(' ')
  return (
    <Panel className={classes} {...props}>
      {label ? <SectionLabel as="h2">{label}</SectionLabel> : null}
      {children}
    </Panel>
  )
}
