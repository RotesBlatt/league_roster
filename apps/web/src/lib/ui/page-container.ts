/**
 * The page column widths, centred (ui-rework.md §11.2/§11.7.2). 1240px is the one column for all
 * team pages — header and main share it; narrow is prose/forms (auth, profile); wide is kept for
 * future pages that genuinely need more room.
 */
export const PAGE_WIDTHS = {
  narrow: '40rem',
  default: '1240px',
  wide: '88rem',
} as const

export type PageWidth = keyof typeof PAGE_WIDTHS

/**
 * Which column a route lives in. Every team page shares the one default column so the header and
 * the page body never change width between routes.
 */
export function pageWidthFor(_pathname: string): PageWidth {
  return 'default'
}
