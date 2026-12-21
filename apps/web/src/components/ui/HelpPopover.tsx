import { type ReactNode, useId, useState } from 'react'
import styles from './HelpPopover.module.css'

/**
 * The `?` legend trigger (ui-rework.md §11.3 pools, §11.4): the panel opens on hover *and* on
 * keyboard focus and Escape closes it — never a hover-only fact. The trigger names itself for
 * screen readers and describes the panel, which is the tooltip it points at.
 */
export function HelpPopover({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only delegates the child button's hover/focus/Escape events and keeps the panel open while the pointer is inside it; the button is the accessible control
    <span
      className={styles.help}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        setOpen(false)
        event.currentTarget.querySelector('button')?.blur()
      }}
    >
      <button
        type="button"
        className={styles.trigger}
        aria-label={label}
        aria-describedby={panelId}
        aria-expanded={open}
      >
        ?
      </button>
      <span id={panelId} role="tooltip" className={styles.panel} data-open={open}>
        {children}
      </span>
    </span>
  )
}
