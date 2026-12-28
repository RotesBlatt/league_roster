import { deriveOutcome, deriveScore, summarize, type TypeSummary } from '@lol/shared'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { type MatchdayRow, matchdays, matchGames, opponents } from '../db/schema.ts'

/**
 * The head-to-head view (matchdays.md §11). A `WHERE opponentId = ?` and the same `summarize()` as
 * the Bilanz — that is the whole feature, and it is why `opponent` is a table (§3) and why notes are
 * scoped to it (§9).
 */

const MAX_TEXT = 2000

/** The same fold the create path uses (§3): case and surrounding whitespace are not identity. */
const OPPONENT_FOLD_WHITESPACE = ' \t\n\r'

/**
 * The suggestion search matches `q` as a literal substring, so LIKE wildcards in `q` are escaped
 * and the query is folded the same way the name is: lower + trim. Pure, and the one rule the
 * search owns — the ordering and the cap live in the query below.
 */
export function likePattern(q: string): string {
  const folded = q.trim().toLowerCase()
  const escaped = folded.replace(/[\\%_]/g, (char) => `\\${char}`)
  return `%${escaped}%`
}

export type OpponentSuggestion = { id: string; name: string }

/**
 * The opponent suggestions for the new-matchday form (matchday-form-ux.md §2): substring match
 * over the team's opponents, top 8, most recently played first — "recent" is what members
 * remember, so the order follows the latest `matchday.playDate`, not `createdAt`. Opponents that
 * were never played follow, newest first.
 */
export async function searchOpponents(
  db: Db,
  input: { teamId: string; q: string },
): Promise<OpponentSuggestion[]> {
  const pattern = likePattern(input.q)
  const rows = await db.execute<OpponentSuggestion>(sql`
    select o.id, o.name
    from opponent o
    left join (
      select m."opponentId", max(m."playDate") as "lastPlayed"
      from matchday m
      where m."teamId" = ${input.teamId}
      group by m."opponentId"
    ) played on played."opponentId" = o.id
    where o."teamId" = ${input.teamId}
      and lower(btrim(o.name, ${OPPONENT_FOLD_WHITESPACE})) like ${pattern}
    order by played."lastPlayed" desc nulls last, o."createdAt" desc
    limit 8
  `)
  return rows as OpponentSuggestion[]
}

export type HeadToHeadResult =
  | {
      ok: true
      opponent: { id: string; name: string; note: string | null; createdAt: Date }
      /** per type, never combined: a scrim win is not a league win (§10.2) */
      summary: Record<string, TypeSummary>
      matchdays: (MatchdayRow & {
        score: { wins: number; losses: number; played: number }
        outcome: string
        games: { id: string; idx: number; result: string | null; side: string | null }[]
      })[]
    }
  | { ok: false; status: 404; message: string }

/** Newest first (§11). Score and outcome are derived here, exactly as the list does (§4). */
export async function readHeadToHead(
  db: Db,
  input: { teamId: string; opponentId: string },
): Promise<HeadToHeadResult> {
  const [opponent] = await db
    .select()
    .from(opponents)
    .where(and(eq(opponents.id, input.opponentId), eq(opponents.teamId, input.teamId)))
  // another team's id is *absent*, not forbidden: 404 never confirms existence (§12)
  if (!opponent) return { ok: false, status: 404, message: 'No such opponent.' }

  const rows = await db
    .select()
    .from(matchdays)
    .where(and(eq(matchdays.opponentId, opponent.id), eq(matchdays.teamId, input.teamId)))
    .orderBy(desc(matchdays.playDate), desc(matchdays.startMinute))

  const games =
    rows.length === 0
      ? []
      : await db
          .select()
          .from(matchGames)
          .where(
            inArray(
              matchGames.matchId,
              rows.map((row) => row.id),
            ),
          )
          .orderBy(asc(matchGames.idx))

  const gamesOf = new Map<string, typeof games>()
  for (const game of games) {
    const bucket = gamesOf.get(game.matchId)
    if (bucket) bucket.push(game)
    else gamesOf.set(game.matchId, [game])
  }

  const withGames = rows.map((row) => {
    const rowGames = gamesOf.get(row.id) ?? []
    return {
      ...row,
      score: deriveScore(rowGames),
      outcome: deriveOutcome(row, rowGames),
      games: rowGames,
    }
  })

  return {
    ok: true,
    opponent: {
      id: opponent.id,
      name: opponent.name,
      note: opponent.note,
      createdAt: opponent.createdAt,
    },
    summary: summarize(withGames),
    matchdays: withGames,
  }
}

export type SetOpponentNoteResult =
  | { ok: true; note: string | null }
  | { ok: false; status: 400 | 404; message: string }

/**
 * `opponent.note` — knowledge that accumulates ("their jungler always level-2 ganks bot", §9).
 * It lives with the opponent so it is there the *next* time, which is the whole point of scouting.
 *
 * Any member writes it (§12), and the archive freeze does not apply: this is not the matchday row.
 */
export async function setOpponentNote(
  db: Db,
  input: { teamId: string; opponentId: string; note: unknown },
): Promise<SetOpponentNoteResult> {
  const raw = input.note
  if (raw !== null && typeof raw !== 'string') {
    return { ok: false, status: 400, message: 'note must be a string or null.' }
  }
  if (typeof raw === 'string' && raw.length > MAX_TEXT) {
    return { ok: false, status: 400, message: 'note is too long.' }
  }
  // blank means "no note" — stored as NULL, never as an empty string
  const note = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null

  const [row] = await db
    .update(opponents)
    .set({ note })
    .where(and(eq(opponents.id, input.opponentId), eq(opponents.teamId, input.teamId)))
    .returning({ id: opponents.id, note: opponents.note })
  if (!row) return { ok: false, status: 404, message: 'No such opponent.' }

  return { ok: true, note: row.note }
}
