import { Box, Paper, Stack, Text, UnstyledButton } from '@mantine/core'
import { IconArrowDown, IconArrowUp, IconEye, IconTransfer, IconTrash } from '@tabler/icons-react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { ChipAction, ChipActionKey } from '../../lib/pools/chip-actions.ts'
import { type CloseGrace, createCloseGrace } from '../../lib/pools/close-grace.ts'
import styles from './ChipActions.module.css'

/**
 * The chip's action panel, **at the pointer** (champion-pools.md §7).
 *
 * A `Menu` anchored to the chip was wrong twice: it rendered at the page's top-left because the
 * anchor was a component that could not forward its ref (so Floating UI had no rect to measure), and
 * it stayed open until something else closed it. This panel is positioned from the `contextmenu`
 * event's own coordinates and closes on the three things a person actually does next: leaves it,
 * presses Escape, or clicks anywhere else.
 *
 * **Leaving is a grace window, not a dismissal** (`close-grace.ts`): the pointer has
 * `CLOSE_GRACE_MS` to come back before the panel goes. Instant closing made the menu disappear
 * under the cursor on the way to an item — the common path, not the edge case.
 *
 * Rendered into a portal because the chip lives inside a transformed, scrollable grid — a panel
 * nested there would be clipped by the column and moved by the drag transform.
 */

const ICONS = {
  up: <IconArrowUp size={14} />,
  down: <IconArrowDown size={14} />,
  'to-other-section': <IconTransfer size={14} />,
  'to-blind': <IconEye size={14} />,
  remove: <IconTrash size={14} />,
} satisfies Record<ChipActionKey, React.ReactNode>

const WIDTH = 190
const HEIGHT = 190

/** Keep the panel on screen: a right-click near the edge must not open a clipped menu. */
function clamp(at: { x: number; y: number }): { x: number; y: number } {
  const maxX = Math.max(8, window.innerWidth - WIDTH - 8)
  const maxY = Math.max(8, window.innerHeight - HEIGHT - 8)
  return { x: Math.min(at.x, maxX), y: Math.min(at.y, maxY) }
}

export function ChipActions({
  at,
  actions,
  onClose,
  onApply,
  returnFocus,
}: {
  /** `null` = closed. Screen coordinates of the right-click. */
  at: { x: number; y: number } | null
  actions: ChipAction[]
  onClose: () => void
  /** Called with the lists the chosen action produces. */
  onApply: (action: ChipAction) => void
  /** The chip that opened the menu; Escape and choosing an action return focus here. */
  returnFocus?: HTMLElement | null
}) {
  const panel = useRef<HTMLDivElement | null>(null)
  // the effect must not re-subscribe on every render just because the parent passed a new closure
  const close = useRef(onClose)
  close.current = onClose

  // one grace per panel; it reads `close.current`, so a new `onClose` from the parent needs no rebuild
  const graceRef = useRef<CloseGrace | null>(null)
  if (graceRef.current === null) graceRef.current = createCloseGrace(() => close.current())
  const grace = graceRef.current

  useEffect(() => {
    if (!at) return

    // the menu opens with focus on its first enabled item, not left behind on the chip
    panel.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      // the keyboard has no grace period: Escape means "now"
      if (event.key === 'Escape') {
        returnFocus?.focus()
        grace.closeNow()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && panel.current?.contains(target)) return
      grace.closeNow()
    }
    const onScroll = () => grace.closeNow()

    document.addEventListener('keydown', onKeyDown)
    // capture, so a click that a chip would swallow still closes the panel
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
      // a pending close must not fire into the next panel
      grace.cancel()
    }
  }, [at, grace, returnFocus])

  if (!at) return null

  const { x, y } = clamp(at)

  const items = () =>
    Array.from(
      panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [],
    )

  const onPanelKeyDown = (event: React.KeyboardEvent) => {
    const enabled = items()
    if (enabled.length === 0) return
    const current = enabled.indexOf(document.activeElement as HTMLElement)
    let next: HTMLElement | undefined

    switch (event.key) {
      case 'ArrowDown':
        next = enabled[(current + 1) % enabled.length]
        break
      case 'ArrowUp':
        next = enabled[(current - 1 + enabled.length) % enabled.length]
        break
      case 'Home':
        next = enabled[0]
        break
      case 'End':
        next = enabled[enabled.length - 1]
        break
      case 'Tab':
        event.preventDefault()
        returnFocus?.focus()
        grace.closeNow()
        return
      default:
        return
    }

    event.preventDefault()
    next?.focus()
  }

  return createPortal(
    <Box
      ref={panel}
      className={styles.panel}
      pos="fixed"
      // explicit px: Mantine turns a numeric style prop into rem, and a menu at "7.5rem" is a
      // cursor position nobody can reason about (or assert on)
      top={`${y}px`}
      left={`${x}px`}
      w={WIDTH}
      // leaving only starts the clock; coming back cancels it (§7)
      onMouseLeave={grace.schedule}
      onMouseEnter={grace.cancel}
      onKeyDown={onPanelKeyDown}
      role="menu"
    >
      <Paper withBorder shadow="md" radius="sm" p={4}>
        <Stack gap={0}>
          {actions.map((action) => (
            <UnstyledButton
              key={action.key}
              role="menuitem"
              tabIndex={-1}
              className={styles.action}
              data-danger={action.danger ? 'true' : undefined}
              disabled={action.disabled}
              onClick={() => {
                onApply(action)
                returnFocus?.focus()
                // the choice is made: no reason to wait out the grace window
                grace.closeNow()
              }}
            >
              <Box component="span" className={styles.icon}>
                {ICONS[action.key]}
              </Box>
              <Text size="sm">{action.label}</Text>
            </UnstyledButton>
          ))}
        </Stack>
      </Paper>
    </Box>,
    document.body,
  )
}
