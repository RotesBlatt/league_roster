import { useMediaQuery } from '@mantine/hooks'
import { theme } from '../../theme.ts'

/**
 * The shell's mobile branch, declared once (ui-rework.md §5.1): below the `md` breakpoint in
 * `theme.ts`. Pages and the shell read this instead of inventing their own media query — the
 * drawer nav, the list shapes and the planner's day view all key off the same line.
 */
export const MOBILE_MEDIA_QUERY = `(max-width: ${theme.breakpoints?.md ?? '62em'})`

export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_MEDIA_QUERY)
}
