import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react'

/**
 * Positions a popup list as a fixed overlay anchored under its field (matchday-form-ux.md §2).
 * Rendering the list through a portal on `document.body` keeps it out of any scrolling container —
 * a modal's form body no longer grows when the list opens, and the list may extend past the
 * dialog's edge, exactly like the date picker's calendar.
 */
export function usePortalList(
  open: boolean,
  fieldRef: RefObject<HTMLElement | null>,
): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>()

  const update = useCallback(() => {
    const field = fieldRef.current
    if (!field) return
    const rect = field.getBoundingClientRect()
    setStyle({
      position: 'fixed',
      top: rect.bottom,
      left: rect.left,
      width: rect.width,
      zIndex: 300,
    })
  }, [fieldRef])

  useLayoutEffect(() => {
    if (open) update()
  }, [open, update])

  useEffect(() => {
    if (!open) return
    window.addEventListener('resize', update)
    // capture: a modal body scrolling must move the list with its field
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, update])

  return open ? style : undefined
}
