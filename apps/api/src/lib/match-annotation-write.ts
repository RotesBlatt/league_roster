import { normalizeMatchNote } from '@lol/shared'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { matchAnnotations, matchParticipants } from '../db/schema.ts'
import { loadTeamAccounts, ourRowsCondition } from './match-read.ts'

/**
 * The one write to `match_annotation` that is not part of hand entry (match-history.md §5.5, §9).
 *
 * Per **team**: the same match keeps one note per team, so two teams that played each other each
 * keep their own. The sync never names this table, which is what makes a note survive every re-fetch
 * structurally rather than by discipline.
 *
 * The match is checked against the same "ours" rule the games list reads with — `match` has no
 * `teamId`, so a bare `matchId` from a client is not authorization to annotate anything. A missing
 * match and a foreign match both answer 404, so the response cannot be used to probe for ids.
 */
export type MatchNoteWrite = {
  matchId: string
  teamId: string
  userId: string
  note: unknown
}

export type MatchNoteResult =
  | { ok: true; note: string | null }
  | { ok: false; status: 400 | 404; message: string }

export async function setMatchNote(db: Db, input: MatchNoteWrite): Promise<MatchNoteResult> {
  const parsed = normalizeMatchNote(input.note)
  if (!parsed.ok) return { ok: false, status: 400, message: parsed.message }

  const { memberIds, puuids } = await loadTeamAccounts(db, input.teamId)
  const ours = ourRowsCondition(memberIds, puuids)
  if (!ours) return { ok: false, status: 404, message: 'Match not found' }

  const [visible] = await db
    .select({ present: sql<number>`1` })
    .from(matchParticipants)
    .where(and(eq(matchParticipants.matchId, input.matchId), ours))
    .limit(1)
  if (!visible) return { ok: false, status: 404, message: 'Match not found' }

  const now = new Date()
  await db
    .insert(matchAnnotations)
    .values({
      matchId: input.matchId,
      teamId: input.teamId,
      note: parsed.note,
      updatedBy: input.userId,
      updatedAt: now,
    })
    // `taggedKind` is deliberately absent from the update: writing a note must not clear the kind
    // a captain set, and a note edit is not a re-tag.
    .onConflictDoUpdate({
      target: [matchAnnotations.matchId, matchAnnotations.teamId],
      set: { note: parsed.note, updatedBy: input.userId, updatedAt: now },
    })

  return { ok: true, note: parsed.note }
}
