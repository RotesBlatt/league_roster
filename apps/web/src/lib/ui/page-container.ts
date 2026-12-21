/**
 * The page column widths, centred (ui-rework.md §11.2/§11.7.2). 1240px is the one column for all
 * team pages — header and main share it; narrow is prose/forms (auth, profile); wide is the
 * exception that has to be justified per page (the planner grid) and is dropped once the pools
 * board fits at 1240px.
 */
export const PAGE_WIDTHS = {
  narrow: '40rem',
  default: '1240px',
  wide: '88rem',
} as const

export type PageWidth = keyof typeof PAGE_WIDTHS

/**
 * Which column a route lives in. The planner is the one justified `wide` page — its seven-day grid
 * is a matrix — and the shell reads this so the header stays aligned with that page.
 */
export function pageWidthFor(pathname: string): PageWidth {
  return /^\/t\/[^/]+\/planner\/?$/.test(pathname) ? 'wide' : 'default'
}
