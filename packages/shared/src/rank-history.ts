import { DIVISIONS, type Division, TIERS, type Tier } from './riot.ts'

/**
 * One number for the rank-trend chart (rank-history.md §3).
 *
 * LP alone sawtooths across divisions, so the chart plots this combined score. Real badges and LP
 * still come from the stored rank; this value exists only to place and order points.
 */

export type RankForScore = {
  tier: Tier | null
  division: Division | null
  lp: number | null
}

const MASTER_PLUS: readonly Tier[] = ['MASTER', 'GRANDMASTER', 'CHALLENGER']
const MASTER_FLOOR = 2800
const DIVISIONS_PER_TIER = 4

/** Unranked has no score, so the chart breaks its line instead of drawing a fake zero. */
export function ladderScore(rank: RankForScore): number | null {
  if (rank.tier === null) return null
  if (MASTER_PLUS.includes(rank.tier)) return MASTER_FLOOR + (rank.lp ?? 0)
  if (rank.division === null) return null

  const tierIndex = TIERS.indexOf(rank.tier)
  const divisionIndex = DIVISIONS.indexOf(rank.division)
  return (
    tierIndex * (DIVISIONS_PER_TIER * 100) +
    (DIVISIONS_PER_TIER - 1 - divisionIndex) * 100 +
    (rank.lp ?? 0)
  )
}
