import { useEffect, useState } from 'react'

/** How long the slide-up close animation runs; keep in step with the CSS keyframes. */
export const REVEAL_CLOSE_MS = 180

/**
 * Keeps an expanding panel mounted until its close animation finishes (ui-rework.md §11.6 slice 8).
 * Returns whether it is still on screen and whether it is playing the closing slide-up.
 */
export function useRevealPresence(open: boolean): { present: boolean; closing: boolean } {
  const [present, setPresent] = useState(open)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (open) {
      setPresent(true)
      setClosing(false)
      return
    }
    if (!present) return

    setClosing(true)
    const timer = setTimeout(() => {
      setPresent(false)
      setClosing(false)
    }, REVEAL_CLOSE_MS)
    return () => clearTimeout(timer)
  }, [open, present])

  return { present, closing }
}
