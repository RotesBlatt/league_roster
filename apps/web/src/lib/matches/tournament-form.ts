import type { TournamentKind } from '@lol/shared'

/**
 * Recording a tournament code (match-history.md §4.7) — the rules, with no React.
 *
 * A **member** action, like entering a match by hand (§10.14): the teammate who knows the code is
 * the one who wants those games to exist. So the form is forgiving and says what is wrong rather
 * than silently refusing, and the validation lives here so the component has nothing to decide —
 * a component cannot be tested without rendering it, and this is the part that decides what the
 * server is asked.
 */

export const TOURNAMENT_KIND_LABELS = {
  tournament: 'Tournament',
  scrim: 'Scrim',
  practice: 'Practice',
} satisfies Record<TournamentKind, string>

export type TournamentDraft = { code: string; kind: TournamentKind; name: string }

export type TournamentBody = { code: string; kind: TournamentKind; name?: string }

export type TournamentDraftResult =
  | { ok: true; body: TournamentBody }
  /** One sentence per problem, all at once — the same shape `validateManualMatch` uses. */
  | { ok: false; problems: string[] }

export function validateTournamentDraft({
  code,
  kind,
  name,
}: TournamentDraft): TournamentDraftResult {
  const problems: string[] = []

  // a code pasted from Discord carries whitespace on both sides more often than not
  const trimmed = code.trim()
  if (trimmed.length === 0) problems.push('Enter the tournament code')
  if (!(kind in TOURNAMENT_KIND_LABELS)) problems.push('Choose what this code is for')

  if (problems.length > 0) return { ok: false, problems }

  const label = name.trim()

  // `name` is omitted rather than sent empty: the server defaults it to "Tournament <code>", and an
  // empty string would travel as a real name
  return {
    ok: true,
    body: label.length > 0 ? { code: trimmed, kind, name: label } : { code: trimmed, kind },
  }
}

export type CodeState = {
  code: string
  lastCheckedAt: string | null
  lastGameId: number | null
}

/**
 * What the panel says about one recorded code.
 *
 * `lastCheckedAt === null` is the important case: it means **no key has been able to query this code
 * yet**, not that it has no games (§4.7). Showing "0 games" there would blame the code for our key.
 */
export function codeStatus(code: CodeState): string {
  if (code.lastCheckedAt === null) return 'Not checked yet'
  if (code.lastGameId === null) return 'Checked · no games yet'

  return `Checked · newest game ${code.lastGameId}`
}
