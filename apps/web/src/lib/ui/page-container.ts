/**
 * The page column widths, in `rem` and centred (ui-rework.md §5). 72rem is the default — ≈60 % of
 * a 1920 px monitor and the full width of a laptop; narrow is prose/forms and wide is the
 * exception that has to be justified per page (the planner grid).
 */
export const PAGE_WIDTHS = {
  narrow: '40rem',
  default: '72rem',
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
