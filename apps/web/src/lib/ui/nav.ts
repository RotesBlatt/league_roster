/**
 * The nav destinations are data, not JSX (ui-rework.md §5.1): the header tabs and the mobile
 * drawer render from this one list, so the drawer cannot drift from the header. Pure module —
 * icons stay with the components that render them.
 */

export type NavItem = {
  /** stable key for the icon mapping at the call site */
  key: string
  to: string
  label: string
}

export function navItems(base: string, isAdmin: boolean): NavItem[] {
  const items: NavItem[] = [
    { key: 'roster', to: `${base}/roster`, label: 'Roster' },
    { key: 'planner', to: `${base}/planner`, label: 'Planner' },
    { key: 'pools', to: `${base}/pools`, label: 'Pools' },
    { key: 'matches', to: `${base}/matches`, label: 'Matches' },
    { key: 'stats', to: `${base}/stats`, label: 'Stats' },
  ]
  // Admin is a destination, not a page anyone stumbles into: captain only, and last
  if (isAdmin) items.push({ key: 'admin', to: `${base}/admin`, label: 'Admin' })
  return items
}
