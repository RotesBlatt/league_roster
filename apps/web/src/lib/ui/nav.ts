/**
 * The nav destinations are data, not JSX (ui-rework.md §5.1): the header tabs and the mobile
 * drawer render from this one list, so the drawer cannot drift from the header. Pure module —
 * icons stay with the components that render them.
 */

import { m } from '@paraglide/messages.js'

export type NavItem = {
  /** stable key for the icon mapping at the call site */
  key: string
  to: string
  label: string
}

export function navItems(base: string, isAdmin: boolean): NavItem[] {
  const items: NavItem[] = [
    { key: 'roster', to: `${base}/roster`, label: m.nav_roster() },
    { key: 'planner', to: `${base}/planner`, label: m.nav_planner() },
    { key: 'pools', to: `${base}/pools`, label: m.nav_pools() },
    { key: 'matches', to: `${base}/matches`, label: m.nav_matches() },
    { key: 'stats', to: `${base}/stats`, label: m.nav_stats() },
  ]
  // Admin is a destination, not a page anyone stumbles into: captain only, and last
  if (isAdmin) items.push({ key: 'admin', to: `${base}/admin`, label: m.nav_admin() })
  return items
}
