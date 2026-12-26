import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import { useChampions } from '../../api/hooks.ts'
import { patchStatusView } from '../../lib/champions/patch-status.ts'
import { iconFor } from '../../lib/ui/icons.ts'
import { Tag } from '../ui/Tag.tsx'
import styles from './PatchStatus.module.css'

/** A chip whose details open on hover, keyboard focus, or tap — never hover-only. */
function ChipTip({ message, children }: { message: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper delegates the trigger button's hover/focus/Escape events and keeps the panel open while the pointer is inside it; the button is the accessible control
    <span
      className={styles.wrap}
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
        aria-describedby={panelId}
        aria-expanded={open}
      >
        {children}
      </button>
      <span id={panelId} role="tooltip" className={styles.panel} data-open={open}>
        {message}
      </span>
    </span>
  )
}

/**
 * The Stats page's statement about the champion cache (hexserve-champion-data.md §5): which patch
 * the labels come from, when it was published, and whether it is still the newest one.
 *
 * It reads the same `useChampions()` query the champion components do, so the chip costs no extra
 * request and cannot disagree with the names rendered in the page below it.
 *
 * Degrades to nothing: while loading, or when the endpoint failed, the page simply has no chip.
 * A reference-data badge is not worth an error state.
 */
export function PatchStatus() {
  const { data } = useChampions()
  if (!data) return null

  const view = patchStatusView(data)

  if (view.kind === 'empty') {
    return (
      <ChipTip message="Champion data could not be fetched yet">
        <Tag tone="muted" shape="chip">
          No champion data
        </Tag>
      </ChipTip>
    )
  }

  const Icon = iconFor(view.tone === 'current' ? 'patch-current' : 'patch-stale')

  return (
    <ChipTip message={view.tooltip}>
      <Tag icon={<Icon size={12} />} tone={view.tone === 'current' ? 'info' : 'gold'} shape="chip">
        {view.text}
      </Tag>
    </ChipTip>
  )
}
