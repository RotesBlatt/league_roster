import type { ComponentPropsWithoutRef } from 'react'
import styles from './Button.module.css'

export const BUTTON_VARIANTS = ['primary', 'ghost', 'danger'] as const

export type ButtonVariant = (typeof BUTTON_VARIANTS)[number]

/**
 * The console button language (ui-rework.md §11.3): one filled gradient primary per view, ghost
 * for secondary actions, danger ghost for destructive ones. `data-variant` carries the look so
 * tests and styles read the same source; the focus ring is the §11.4 violet ring on every variant.
 */
export function Button({
  variant = 'ghost',
  loading = false,
  disabled,
  className,
  type = 'button',
  children,
  ...props
}: ComponentPropsWithoutRef<'button'> & { variant?: ButtonVariant; loading?: boolean }) {
  const classes = [styles.button, styles[variant], className].filter(Boolean).join(' ')
  return (
    <button
      type={type}
      data-variant={variant}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <span className={styles.spinner} aria-hidden /> : null}
      {children}
    </button>
  )
}
