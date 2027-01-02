import type { MatchdayStatus } from '@lol/shared'
import { m } from '../../../paraglide/messages.js'

/**
 * Editing a matchday's own text fields (matchdays.md §8.2, §9, §12).
 *
 * The patch is **minimal on purpose**: a field the member did not touch is not sent, so editing the
 * note can never blank the draft link, and clearing a field sends `null` instead of an empty string
 * (the columns are nullable, and `''` would render as a value that means nothing).
 *
 * Two note scopes, one rule (§9): `match.note` is *this day* ("sub toplaner, no comms") and lives
 * here; `opponent.note` is accumulating knowledge and belongs to the opponent page.
 */

export interface MetaFields {
  note: string | null
  draftUrl: string | null
  multisearchUrl: string | null
}

export interface MetaDraft {
  note: string
  draftUrl: string
  multisearchUrl: string
}

export function metaDraftFromMatchday(matchday: MetaFields): MetaDraft {
  return {
    note: matchday.note ?? '',
    draftUrl: matchday.draftUrl ?? '',
    multisearchUrl: matchday.multisearchUrl ?? '',
  }
}

const KEYS = ['note', 'draftUrl', 'multisearchUrl'] as const

/**
 * The `PATCH …/matchdays/:matchId` body: the text fields when they changed, the archive flag when
 * that is the action. One type for both, because both are the same request.
 */
export type MatchdayPatchBody = Partial<MetaFields> & { status?: MatchdayStatus }

/** Only what actually differs; blank means "clear", i.e. `null`. */
export function metaPatch(draft: MetaDraft, original: MetaFields): Partial<MetaFields> {
  const patch: Partial<MetaFields> = {}
  for (const key of KEYS) {
    const value = draft[key].trim() === '' ? null : draft[key].trim()
    if (value !== original[key]) Object.assign(patch, { [key]: value })
  }
  return patch
}

/**
 * Archive and unarchive are one action with two directions (§12). Archiving freezes the row, which is
 * why it is creator-or-captain — the same authority as deletion.
 */
export function archiveAction(status: string): { next: MatchdayStatus; label: string } {
  return status === 'archived'
    ? { next: 'scheduled', label: m.matchday_unarchive() }
    : { next: 'archived', label: m.matchday_archive() }
}
