/**
 * Score and outcome are derived, never stored (matchdays.md §4). These are the three pure
 * functions that keep the spreadsheet's worst failure mode out of the app: `Ergebnis 2:0` typed
 * by hand while `Games` says 3.
 *
 * Vocabulary discipline (§16): `result` is a *game* (win/loss — games cannot draw), `outcome` is
 * a *match* (win/draw/loss — a Bo2 can end 1:1). Two words, deliberately different.
 */
import type { GameResult } from './matchday.ts'

/** The two columns the derivations read; a schema row is a superset. */
export interface DerivableGame {
  result: GameResult | null
}

export interface DerivableMatch {
  bestOf: number
}

export interface MatchScore {
  wins: number
  losses: number
  played: number
}

/** Count, no storage (§4). Unrecorded games (`result = NULL`) are not played. */
export function deriveScore(games: readonly DerivableGame[]): MatchScore {
  let wins = 0
  let losses = 0
  for (const g of games) {
    if (g.result === 'win') wins++
    else if (g.result === 'loss') losses++
  }
  return { wins, losses, played: wins + losses }
}

/**
 * A series is complete when **either side** has the majority, or when every game has been played.
 * Fewer games than `bestOf` is legal (aborted series, forfeit, bestOf typo) — never force a
 * full set of rows; `idx` is contiguous from 1 but may stop early (§4).
 *
 * Deviation from the doc's literal formula (§4: `wins >= ceil(bestOf/2) || played == bestOf`):
 * that checks only *our* wins, so a 0:2 in a Bo3 — the opponent has the majority, the series is
 * over — would stay "incomplete" forever and the Bilanz would never count the loss. Both sides
 * ending the series is the rule the doc's own examples assume.
 */
export function isSeriesComplete(match: DerivableMatch, games: readonly DerivableGame[]): boolean {
  const { wins, losses, played } = deriveScore(games)
  const majority = Math.ceil(match.bestOf / 2)
  return wins >= majority || losses >= majority || played >= match.bestOf
}

/**
 * For the Bilanz (§4, §10). `incomplete` is not a bug state: a scheduled matchday has zero
 * games, a live one has two of three — and those must not count as wins or losses (§10.2).
 */
export function deriveOutcome(
  match: DerivableMatch,
  games: readonly DerivableGame[],
): 'win' | 'draw' | 'loss' | 'incomplete' {
  if (!isSeriesComplete(match, games)) return 'incomplete'
  const { wins, losses } = deriveScore(games)
  if (wins > losses) return 'win'
  if (wins < losses) return 'loss'
  // A Bo3 can never draw; the equality branch is the correct general rule (a Bo2 can, §4).
  return 'draw'
}
