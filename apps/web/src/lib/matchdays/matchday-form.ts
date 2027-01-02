import { MATCHDAY_TYPES, type MatchdayType, parseMultisearch } from '@lol/shared'
import { m } from '@paraglide/messages.js'
import { getLocale, type Locale } from '@paraglide/runtime.js'

/**
 * The create form's state (matchdays.md §1.1, §7) — plain data, no React.
 *
 * Time is a **wall clock**: "19:00 on the 17th" is a statement about local time, so the form takes a
 * date and a time and produces `playDate` + `startMinute`. A UTC timestamp would drift by an hour
 * across the DST switch, and matchdays are exactly the rows people schedule weeks ahead across it.
 *
 * The client does not invent rules: `formErrors` mirrors the route's own refusals, so a member sees
 * the problem before the round trip.
 */

export interface MatchdayDraft {
  opponentName: string
  type: string
  typeLabel: string
  /** `YYYY-MM-DD`, straight from the date input */
  playDate: string
  /** `HH:mm`, straight from the time input — converted to `startMinute` only in `toBody` */
  startTime: string
  /** a string, because a `<select>` hands one back; `toBody` narrows it */
  bestOf: string
  /** the opponent's op.gg multisearch link, optional (§19 #8); stored verbatim (§5.1) */
  multisearchUrl: string
}

export const BEST_OF_CHOICES = ['1', '2', '3', '4', '5', '7'] as const

const TIME_PATTERN = /^(\d{1,2}):(\d{2})$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** `19:30` → 1170 minutes. `null` for anything that is not a wall clock time. */
export function toStartMinute(time: string): number | null {
  const match = TIME_PATTERN.exec(time.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (!Number.isInteger(hours) || hours < 0 || hours > 23) return null
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}

/** The inverse, for editing an existing matchday: 1170 → `19:30`. */
export function toStartTime(minute: number): string {
  const hours = Math.floor(minute / 60)
  const minutes = minute % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/**
 * A new draft starts on the **team's** today (§7) at 19:00, Bo3 — the shape of an ordinary scrim,
 * so the common case is zero edits.
 */
export function emptyMatchdayDraft(today: string): MatchdayDraft {
  return {
    opponentName: '',
    type: 'scrim',
    typeLabel: '',
    playDate: today,
    startTime: '19:00',
    bestOf: '3',
    multisearchUrl: '',
  }
}

/** The start time's refusal, shared by the form's errors and the time field's invalid report. */
export function timeError(locale: Locale = getLocale()): string {
  return m.matchday_form_error_time({}, { locale })
}

/** Every problem at once, like the route's own validator. */
export function formErrors(draft: MatchdayDraft, locale: Locale = getLocale()): string[] {
  const errors: string[] = []

  if (draft.opponentName.trim() === '') {
    errors.push(m.matchday_form_error_opponent({}, { locale }))
  }

  if (draft.type === 'other' && draft.typeLabel.trim() === '') {
    errors.push(m.matchday_form_error_type_label({}, { locale }))
  }

  if (!DATE_PATTERN.test(draft.playDate)) errors.push(m.matchday_form_error_date({}, { locale }))

  if (toStartMinute(draft.startTime) === null) errors.push(timeError(locale))

  if (!BEST_OF_CHOICES.includes(draft.bestOf as (typeof BEST_OF_CHOICES)[number])) {
    errors.push(m.matchday_form_error_best_of({}, { locale }))
  }

  /**
   * §19 #8: the link is optional, but a filled one has to be an op.gg multisearch URL — the same
   * parser the import route uses, so the refusal is the import's own sentence, not a new rule.
   */
  const link = draft.multisearchUrl.trim()
  if (link !== '') {
    const parsed = parseMultisearch(link)
    if ('error' in parsed) errors.push(parsed.error)
  }

  return errors
}

export function isSubmittable(draft: MatchdayDraft): boolean {
  return formErrors(draft).length === 0
}

export interface MatchdayBody {
  opponentName: string
  type: MatchdayType
  typeLabel: string | null
  playDate: string
  startMinute: number
  bestOf: number
  /** trimmed, or `null` when the field is blank — the route stores `null`, never `''` */
  multisearchUrl: string | null
}

/**
 * Exactly the JSON the route accepts. A blank label is `null`, not `''`: the schema's `type = other`
 * check looks for a real label, and an empty string is not one.
 */
export function toBody(draft: MatchdayDraft): MatchdayBody {
  const startMinute = toStartMinute(draft.startTime)
  return {
    opponentName: draft.opponentName.trim(),
    type: draft.type as MatchdayType,
    typeLabel:
      draft.type === 'other' && draft.typeLabel.trim() !== '' ? draft.typeLabel.trim() : null,
    playDate: draft.playDate,
    // `formErrors` is the gate; this keeps the type honest without pretending 0 is a real fallback
    startMinute: startMinute ?? 0,
    bestOf: Number(draft.bestOf),
    multisearchUrl: draft.multisearchUrl.trim() !== '' ? draft.multisearchUrl.trim() : null,
  }
}

/** The competition choices the form offers, with a readable label each (§3). */
export function typeChoices(
  locale: Locale = getLocale(),
): { value: MatchdayType; label: string }[] {
  return MATCHDAY_TYPES.map((type) => ({
    value: type,
    label:
      type === 'scrim'
        ? m.matchday_type_scrim({}, { locale })
        : type === 'ace_league'
          ? m.matchday_type_ace_league({}, { locale })
          : type === 'prime_league'
            ? m.matchday_type_prime_league({}, { locale })
            : m.matchday_type_other({}, { locale }),
  }))
}
