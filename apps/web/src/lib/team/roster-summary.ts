import type { RosterEntryDto } from '@lol/api/schema-types'

/**
 * The header status pill's sentence: the active count, plus the inactive half only when
 * someone actually sits out. An empty roster says zero rather than nothing.
 */
export function rosterStatusSummary(rows: RosterEntryDto[]): string {
  const active = rows.filter((row) => row.isActive).length
  const inactive = rows.length - active
  return inactive === 0 ? `${active} active` : `${active} active · ${inactive} inactive`
}
