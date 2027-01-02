import { m } from '@paraglide/messages.js'
import { getLocale, type Locale } from '@paraglide/runtime.js'

/**
 * The one locale-aware formatting module (i18n.md §6). Every date, time and winrate in the app goes
 * through here, so a locale is an argument and never a literal: `en` reads as `en-GB` (24-hour,
 * `dd/mm/yyyy` — the app shows wall-clock times like `1440` = midnight in the planner, and `en-US`
 * would fight that), `de` as `de-DE`. The argument defaults to the reader's locale, so views call
 * these without threading `getLocale()` through every render.
 */

const LOCALE_MAP: Record<Locale, string> = {
  en: 'en-GB',
  de: 'de-DE',
}

/** A date in the reader's locale; `options` decides which parts show, the locale decides how. */
export function formatDate(
  ms: number,
  locale: Locale = getLocale(),
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(LOCALE_MAP[locale], options).format(ms)
}

/** `18:04` — 24-hour in both locales, optionally in a fixed zone. */
export function formatTime(ms: number, locale: Locale = getLocale(), timeZone?: string): string {
  return formatDate(ms, locale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  })
}

/** `64%` in English, `64 %` in German — an interpolated message, never concatenation (§4 rule 3). */
export function formatWinrate(winrate: number | null, locale: Locale = getLocale()): string {
  if (winrate === null) return '–'
  return m.stats_winrate({ value: winrate }, { locale }) as string
}

/**
 * A fixed Monday-based UTC date, so a weekday label never depends on the reader's calendar: the
 * index is the planner's own (0 = Monday … 6 = Sunday), formatted as the short weekday.
 */
const MONDAY_ANCHOR = Date.UTC(2024, 0, 1) // 2024-01-01 was a Monday

/** `Mon` / `Mo` — the short weekday name for the planner's Monday-based day index. */
export function formatWeekday(dayOfWeek: number, locale: Locale = getLocale()): string {
  return formatDate(MONDAY_ANCHOR + dayOfWeek * 86_400_000, locale, {
    weekday: 'short',
    timeZone: 'UTC',
  })
}

/** The seven weekday labels, Monday first — the day axis and the day tabs share one source. */
export function weekdayLabels(locale: Locale = getLocale()): string[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => formatWeekday(dayOfWeek, locale))
}
