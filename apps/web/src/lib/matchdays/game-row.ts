import { type GameResult, type GameSide, withTimestamp } from '@lol/shared'

/**
 * One game row's editing rule (matchdays.md §2.1, §8.3).
 *
 * The manual path is the product: a member types W/L, side and a VOD at 23:40 on a phone. So the
 * patch is always the **whole row**, never a diff — with an explicit `null` for an empty field, so a
 * cleared VOD really is cleared instead of silently keeping the old one.
 */

/** The subset of a `match_game` row this page reads. */
export interface GameLike {
  result: GameResult | null
  side: GameSide | null
  vodUrl: string | null
  vodNote: string | null
}

/** What the inputs hold: strings, because a text field cannot hold `null`. */
export interface GameDraft {
  result: string | null
  side: string | null
  vodUrl: string
  vodNote: string
}

export function draftFromGame(game: GameLike): GameDraft {
  return {
    result: game.result,
    side: game.side,
    vodUrl: game.vodUrl ?? '',
    vodNote: game.vodNote ?? '',
  }
}

export interface GamePatchBody {
  result: GameResult | null
  side: GameSide | null
  vodUrl: string | null
  vodNote: string | null
}

/** Blank input means "no link/note", i.e. `null` — never an empty string in the column. */
export function gamePatch(draft: GameDraft): GamePatchBody {
  const text = (value: string): string | null => (value.trim() === '' ? null : value.trim())
  return {
    result: (draft.result as GameResult | null) ?? null,
    side: (draft.side as GameSide | null) ?? null,
    vodUrl: text(draft.vodUrl),
    vodNote: text(draft.vodNote),
  }
}

const HOURS = /(\d{1,2}):(\d{2}):(\d{2})/
const MINUTES = /(\d{1,2}):(\d{2})/

/**
 * The first timestamp in a free-text note, in seconds (§8.3): `19:42` → 1182, `1:19:42` → 4782.
 *
 * The note stays free text — "19:42 first blood, 28:10 Baron throw" is the right level of structure
 * for this table — but the *first* one is enough to make "watch from here" a single tap.
 * `null` for a note without a usable timestamp: a wrong offset is worse than no button.
 */
export function noteTimestamp(note: string | null): number | null {
  if (note === null) return null

  const hours = HOURS.exec(note)
  if (hours) {
    const [h, m, s] = [Number(hours[1]), Number(hours[2]), Number(hours[3])]
    if (m < 60 && s < 60) return h * 3600 + m * 60 + s
  }

  const minutes = MINUTES.exec(note)
  if (minutes) {
    const [m, s] = [Number(minutes[1]), Number(minutes[2])]
    if (s < 60) return m * 60 + s
  }

  return null
}

/**
 * The VOD link, jumped to the note's first timestamp when the host supports it (§8.3). Anything else
 * comes back as stored — `withTimestamp` never mangles an unsupported link to be clever.
 */
export function watchLink(game: Pick<GameLike, 'vodUrl' | 'vodNote'>): string | null {
  if (game.vodUrl === null || game.vodUrl.trim() === '') return null
  const seconds = noteTimestamp(game.vodNote ?? null)
  return seconds === null ? game.vodUrl : withTimestamp(game.vodUrl, seconds)
}

/**
 * The note's timestamp as people write it (`19:42`, `1:19:42`), for a button label like
 * "VOD ab 19:42". `null` when the note has none — then the button simply says "VOD ansehen".
 */
export function timestampLabel(note: string | null): string | null {
  const seconds = noteTimestamp(note)
  if (seconds === null) return null

  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')

  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`
}
