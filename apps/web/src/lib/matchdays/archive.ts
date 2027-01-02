import { MATCHDAY_TYPES, type TypeSummary } from '@lol/shared'
import { m } from '@paraglide/messages.js'
import { getLocale, type Locale } from '@paraglide/runtime.js'
import { formatDate } from '../i18n/format.ts'
import type { Tone } from '../ui/tone.ts'

/**
 * The archive view's arithmetic (matchdays.md §4, §10). Pure, because every number here is a way to
 * be wrong once and be wrong everywhere: a rounded percentage, an unplayed match counted as a loss,
 * `0 %` instead of `—`, or a window computed from the browser's clock (§7).
 */

/**
 * "This split", expressed as a date range (§10.4): no season column, because a season model is a
 * scheduling feature wearing a statistics hat. The window is built from the **team's** today, which
 * the list route returns — never from `Date.now()` here.
 */
export const DEFAULT_WINDOW_DAYS = 90

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The window: **`days` days back from today, with no upper bound**.
 *
 * Open-ended on purpose. A window that stopped at `today` would hide every *scheduled* matchday —
 * the ones "Anstehend" exists to show (§13) and the ones §10.2 counts as `unplayed` — so the Bilanz
 * would silently ignore the fixture the team is preparing for.
 */
export function bilanzRange(
  today: string,
  days: number = DEFAULT_WINDOW_DAYS,
): { from: string; to: null } {
  const end = new Date(`${today}T00:00:00Z`)
  const start = new Date(end.getTime() - (days - 1) * DAY_MS)
  return { from: start.toISOString().slice(0, 10), to: null }
}

const TYPE_MESSAGES: Record<string, () => string> = {
  scrim: () => m.matchday_type_scrim(),
  ace_league: () => m.matchday_type_ace_league(),
  prime_league: () => m.matchday_type_prime_league(),
  other: () => m.matchday_type_other(),
}

/**
 * The competition (§3). `other` carries its own label, because leagues come and go and the enum
 * should not; without one it still renders something rather than an empty cell.
 */
export function typeLabel(type: string, label: string | null): string {
  if (type === 'other' && label !== null && label.trim() !== '') return label.trim()
  const message = TYPE_MESSAGES[type]
  return message === undefined ? type : message()
}

export interface OutcomeBadge {
  /** W / D / L (§16: the UI may say these, the code never does) */
  short: string
  label: string
  /** Meaning, not a [PERSON_NAME] colour name — the `Tag` tone vocabulary (ui-rework.md §4). */
  tone: Tone
}

/** `outcome` is a **match**'s, which can draw; a game's `result` cannot (§16). */
export function outcomeBadge(outcome: string): OutcomeBadge {
  switch (outcome) {
    case 'win':
      return { short: 'W', label: 'Win', tone: 'success' }
    case 'draw':
      return { short: 'D', label: 'Draw', tone: 'muted' }
    case 'loss':
      return { short: 'L', label: 'Loss', tone: 'danger' }
    default:
      // a scheduled or half-played series is not a bug state (§4)
      return { short: '–', label: 'unplayed', tone: 'muted' }
  }
}

/** `2:1` — derived, never stored (§4). */
export function scoreText(score: { wins: number; losses: number }): string {
  return `${score.wins}:${score.losses}`
}

/**
 * The **games** winrate (§10.1), rounded once here on an already-final ratio, and `—` when nothing
 * has been played: `0/0` is not `0 %` (§10.3).
 */
export function winrateText(ratio: number | null): string {
  if (ratio === null) return '—'
  return `${Math.round(ratio * 100)} %`
}

export interface BilanzRow {
  type: string
  label: string
  matchesText: string
  gamesText: string
  winrateText: string
  /** the raw game winrate, for the UI's bar; `null` when nothing was played (§10.3) */
  winrate: number | null
  /** `3 offen` — visible as a footnote, never folded into the losses (§10.2) */
  unplayedText: string | null
}

/**
 * One row per type, in vocabulary order, **never combined** (§10.2): a scrim win is not a league
 * win. Matches and games stay different numbers because a 2:0 and a 2:1 are one match win each and
 * very different game records (§10.1).
 */
export function bilanzRows(summary: Record<string, TypeSummary>): BilanzRow[] {
  const ordered = [
    ...MATCHDAY_TYPES.filter((type) => summary[type] !== undefined),
    ...Object.keys(summary).filter((type) => !(MATCHDAY_TYPES as readonly string[]).includes(type)),
  ]

  return ordered.map((type) => {
    const row = summary[type] as TypeSummary
    return {
      type,
      label: typeLabel(type, null),
      matchesText: `${row.matches.win} W · ${row.matches.draw} D · ${row.matches.loss} L`,
      gamesText: `${row.games.win} : ${row.games.loss}`,
      winrateText: winrateText(row.gameWinrate),
      winrate: row.gameWinrate,
      unplayedText: row.matches.unplayed > 0 ? `${row.matches.unplayed} unplayed` : null,
    }
  })
}

/** What one list row carries, already derived by the API (§4). */
export interface MatchdayListRow {
  type: string
  status: string
  score: { wins: number; losses: number; played: number }
  outcome: string
}

/**
 * The Bilanz over a list page (§10). The API already derived each row's `score` and `outcome`, so
 * this sums one level up instead of re-counting games — the same arithmetic as `summarize`, on data
 * that is already final. Unplayed matchdays are counted as `unplayed`, never as losses (§10.2).
 */
export function summarizeList(rows: readonly MatchdayListRow[]): Record<string, TypeSummary> {
  const byType = new Map<string, TypeSummary>()

  for (const row of rows) {
    let summary = byType.get(row.type)
    if (!summary) {
      summary = {
        matches: { win: 0, draw: 0, loss: 0, unplayed: 0 },
        games: { win: 0, loss: 0, played: 0 },
        gameWinrate: null,
      }
      byType.set(row.type, summary)
    }

    if (row.outcome === 'incomplete') summary.matches.unplayed += 1
    else if (row.outcome === 'win') summary.matches.win += 1
    else if (row.outcome === 'draw') summary.matches.draw += 1
    else if (row.outcome === 'loss') summary.matches.loss += 1

    summary.games.win += row.score.wins
    summary.games.loss += row.score.losses
    summary.games.played += row.score.played
  }

  for (const summary of byType.values()) {
    summary.gameWinrate = summary.games.played > 0 ? summary.games.win / summary.games.played : null
  }

  return Object.fromEntries(byType)
}

/**
 * The default view's window, applied locally.
 *
 * The list request is **unfiltered** on purpose: `today` arrives with it, and `bilanzRange` then
 * defines the window from the team's clock (§7). The API's own `from`/`to` are for an *explicit*
 * range — a URL someone shares — not for a default this page can compute without a second request.
 */
export function filterByRange<T extends { playDate: string }>(
  rows: readonly T[],
  range: { from: string; to: string | null } | null,
): T[] {
  if (range === null) return [...rows]
  return rows.filter(
    (row) => row.playDate >= range.from && (range.to === null || row.playDate <= range.to),
  )
}

/** The columns the one-page split reads; a list row is a superset. */
export interface DatedRow {
  playDate: string
  status: string
}

/**
 * The page's two lists (§13): **anstehend** and **vergangen**.
 *
 * Two rules that are easy to get subtly wrong:
 *
 * - *today counts as upcoming.* A 19:00 scrim looked at 21:00 is the one you are playing — the card
 *   you want, not "nothing scheduled" (§13). So the comparison is `>=`, not `>`.
 * - *archiving beats the date.* An archived matchday is frozen by a human decision, so it belongs in
 *   the past list even if its date is still ahead.
 *
 * Upcoming is soonest-first (that is the reading order of "what is next"), past is newest-first.
 */
export function splitByUpcoming<T extends DatedRow>(
  rows: readonly T[],
  today: string,
): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = []
  const past: T[] = []
  for (const row of rows) {
    if (row.status !== 'archived' && row.playDate >= today) upcoming.push(row)
    else past.push(row)
  }

  upcoming.sort((a, b) => a.playDate.localeCompare(b.playDate))
  past.sort((a, b) => b.playDate.localeCompare(a.playDate))
  return { upcoming, past }
}

/** What the page opens with: the next matchday, else the newest past one, else nothing. */
export function defaultMatchdayId(rows: readonly DatedRow[], today: string): string | null {
  const { upcoming, past } = splitByUpcoming(rows, today)
  const first = upcoming[0] ?? past[0]
  return first === undefined ? null : (first as DatedRow & { id: string }).id
}

/**
 * Whether the scouting panel is complete (§6): every **player** has a role. A coach needs none
 * (§6.1), and an empty roster is not "all assigned" — there is nothing to have assigned.
 */
export function rolesAssigned(
  players: readonly { kind: string; position: string | null }[],
): boolean {
  if (players.length === 0) return false
  return players.every((player) => player.kind === 'coach' || player.position !== null)
}

/**
 * `2026-12-06` → `Sun 06 Dec` (en) / `So., 06. Dez.` (de) — the header's date, in the shape people
 * write it.
 *
 * Formatted in **UTC on purpose**: the value is a calendar date, not an instant, so letting the
 * browser's zone shift it would turn a Sunday matchday into a Saturday one for a member abroad (§7).
 */
export function formatDayLabel(playDate: string, locale: Locale = getLocale()): string {
  const date = new Date(`${playDate}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return playDate
  return formatDate(date.getTime(), locale, {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  })
}
