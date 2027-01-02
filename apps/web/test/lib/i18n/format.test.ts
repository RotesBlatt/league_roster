import { afterEach, describe, expect, test } from 'bun:test'
import { getLocale, overwriteGetLocale } from '@paraglide/runtime.js'
import {
  formatDate,
  formatTime,
  formatWeekday,
  formatWinrate,
  weekdayLabels,
} from '../../../src/lib/i18n/format.ts'

const originalGetLocale = getLocale

afterEach(() => {
  overwriteGetLocale(originalGetLocale)
})

/**
 * The one locale-aware formatting module (i18n.md §6): every date/time/winrate in the app goes
 * through here, so a locale is an argument and never a literal. Same instant, two locales, two
 * expected strings — the proof that the mapping `en` → `en-GB`, `de` → `de-DE` reaches the output.
 * Callers that do not care about the reader's locale omit the argument and take the runtime's.
 */

const instant = Date.UTC(2026, 11, 6, 18, 4) // 2026-12-06T18:04:00Z, a Sunday

describe('formatDate', () => {
  test('the same instant reads differently per locale', () => {
    const options: Intl.DateTimeFormatOptions = {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    }
    expect(formatDate(instant, 'en', options)).toBe('Sun 06 Dec')
    expect(formatDate(instant, 'de', options)).toBe('So., 06. Dez.')
  })

  test('numeric dates keep each locale separator style', () => {
    const options: Intl.DateTimeFormatOptions = {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'UTC',
    }
    expect(formatDate(instant, 'en', options)).toBe('06/12/2026')
    expect(formatDate(instant, 'de', options)).toBe('06.12.2026')
  })

  test('without a locale argument the reader’s locale is used', () => {
    // views rely on the default: the runtime locale decides, not a literal at the call site
    overwriteGetLocale(() => 'de')
    const options: Intl.DateTimeFormatOptions = {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    }
    expect(formatDate(instant, undefined, options)).toBe('So., 06. Dez.')
  })
})

describe('formatTime', () => {
  test('24-hour clock in both locales', () => {
    expect(formatTime(instant, 'en', 'UTC')).toBe('18:04')
    expect(formatTime(instant, 'de', 'UTC')).toBe('18:04')
  })
})

describe('formatWeekday', () => {
  test('the Monday-based index reads as the short weekday in each locale', () => {
    expect(formatWeekday(0, 'en')).toBe('Mon')
    expect(formatWeekday(0, 'de')).toBe('Mo')
    expect(formatWeekday(6, 'en')).toBe('Sun')
    expect(formatWeekday(6, 'de')).toBe('So')
  })

  test('without a locale argument the reader’s locale is used', () => {
    overwriteGetLocale(() => 'de')
    expect(formatWeekday(1)).toBe('Di')
  })
})

describe('weekdayLabels', () => {
  test('seven labels, Monday first, in the reader’s locale', () => {
    expect(weekdayLabels('en')).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(weekdayLabels('de')).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'])
  })

  test('without a locale argument the reader’s locale is used', () => {
    overwriteGetLocale(() => 'de')
    expect(weekdayLabels()).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'])
  })
})

describe('formatWinrate', () => {
  test('a whole percent, spaced the way German writes it', () => {
    expect(formatWinrate(64, 'en')).toBe('64%')
    expect(formatWinrate(64, 'de')).toBe('64 %')
  })

  test('no games is a dash, not 0%', () => {
    expect(formatWinrate(null, 'en')).toBe('–')
    expect(formatWinrate(null, 'de')).toBe('–')
  })

  test('without a locale argument the reader’s locale is used', () => {
    overwriteGetLocale(() => 'de')
    expect(formatWinrate(64, undefined)).toBe('64 %')
  })
})
