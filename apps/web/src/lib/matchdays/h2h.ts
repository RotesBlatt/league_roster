/**
 * The head-to-head tag (ui-rework slice 7): what the rivalry says, derived from the matchday list
 * the page already holds. Pure, because a rivalry fact is arithmetic — and arithmetic that lives in
 * a component is arithmetic that drifts.
 *
 * The input is the list's own shape: newest-first rows carrying `opponentId` and the derived
 * `outcome` (`'win' | 'draw' | 'loss' | 'incomplete'`). The **whole list**, never the Bilanz window:
 * a head-to-head is a fact about the rivalry, not about the date filter — and it is not capped,
 * the rivalry is counted in full.
 */

export interface H2hSummary {
  wins: number
  losses: number
  /** how many matchdays the rivalry has — the tag says "in the last N" */
  considered: number
}

/**
 * `null` when there is no decided history: an opponent with only scheduled, half-played or drawn
 * matchdays gets no tag rather than a `0–0` that reads as a result.
 */
export function h2hSummary(
  matchdays: readonly { opponentId: string; outcome: string }[],
  opponentId: string,
): H2hSummary | null {
  const rivalry = matchdays.filter((row) => row.opponentId === opponentId)
  let wins = 0
  let losses = 0
  for (const row of rivalry) {
    if (row.outcome === 'win') wins++
    else if (row.outcome === 'loss') losses++
  }
  if (wins + losses === 0) return null
  return { wins, losses, considered: rivalry.length }
}
