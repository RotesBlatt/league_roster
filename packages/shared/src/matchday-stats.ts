/**
 * Score and outcome are derived, never stored (matchdays.md §4). These are the three pure
 * functions that keep the spreadsheet's worst failure mode out of the app: `Ergebnis 2:0` typed
 * by hand while `Games` says 3.
 *
 * Vocabulary discipline (§16): `result` is a *game* (win/loss — games cannot draw), `outcome` is
 * a *match* (win/draw/loss — a Bo2 can end 1:1). Two words, deliberately different.
 */
import type { EnemyKind, GameResult } from './matchday.ts'
import { ROLES, type Role } from './team.ts'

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

/** The columns `summarize` reads per match; a schema row is a superset. */
export interface SummarizableMatch extends DerivableMatch {
  type: string
  status: string
  games: readonly DerivableGame[]
}

export interface TypeSummary {
  matches: { win: number; draw: number; loss: number; unplayed: number }
  games: { win: number; loss: number; played: number }
  /** The **games** winrate as a ratio (0..1), `null` when played = 0 (§10.3). Rounding happens
   *  once, at render, on this already-final ratio — a stored rounded percentage would drift. */
  gameWinrate: number | null
}

/**
 * The Bilanz (§10). Per type, never combined: a scrim win is not a league win (§10.2). Matches
 * and games are different numbers and stay different (§10.1). `scheduled`/`played`-with-NULL
 * games are not losses — counting them as such is the most likely stats bug in the whole feature.
 */
export function summarize(matches: readonly SummarizableMatch[]): Record<string, TypeSummary> {
  const byType = new Map<string, SummarizableMatch[]>()
  for (const m of matches) {
    const bucket = byType.get(m.type)
    if (bucket) bucket.push(m)
    else byType.set(m.type, [m])
  }

  const result: Record<string, TypeSummary> = {}
  for (const [type, typeMatches] of byType) {
    const summary: TypeSummary = {
      matches: { win: 0, draw: 0, loss: 0, unplayed: 0 },
      games: { win: 0, loss: 0, played: 0 },
      gameWinrate: null,
    }
    for (const m of typeMatches) {
      const outcome = deriveOutcome(m, m.games)
      if (outcome === 'incomplete') summary.matches.unplayed++
      else summary.matches[outcome]++
      const score = deriveScore(m.games)
      summary.games.win += score.wins
      summary.games.loss += score.losses
      summary.games.played += score.played
    }
    if (summary.games.played > 0) {
      summary.gameWinrate = summary.games.win / summary.games.played
    }
    result[type] = summary
  }
  return result
}

/** The columns `sortEnemyPlayers` reads per row; a schema row is a superset. */
export interface SortableEnemyPlayer {
  position: Role | null
  kind: EnemyKind
}

/**
 * Render order (§6): ROLES order, then unassigned, then subs, then coach — never insertion order,
 * never paste order. That is the sheet's own lesson: the scouting panel is sorted, the archive row
 * is in paste order, and only one of them is readable. Stable for equal keys, and it does not
 * mutate the input.
 */
export function sortEnemyPlayers<T extends SortableEnemyPlayer>(players: readonly T[]): T[] {
  const kindRank = (kind: EnemyKind) => (kind === 'player' ? 0 : kind === 'sub' ? 1 : 2)
  const positionRank = (position: Role | null) =>
    position === null ? ROLES.length : ROLES.indexOf(position)
  return [...players].sort(
    (a, b) =>
      kindRank(a.kind) - kindRank(b.kind) || positionRank(a.position) - positionRank(b.position),
  )
}
