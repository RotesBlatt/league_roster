import { describe, expect, test } from 'bun:test'
import { parseTime, timeOptions } from '../../../src/lib/ui/time.ts'

/**
 * The console time control's rules (matchday-form-ux.md §2): the 24h list in fixed 15-minute
 * steps, and the typed override's parse. The parse is the wall-clock rule the matchday form
 * enforces, so the field never accepts what the form would refuse.
 */
describe('timeOptions', () => {
  test('the list is 24h in fixed 15-minute steps', () => {
    const options = timeOptions()
    expect(options).toHaveLength(96)
    expect(options[0]).toEqual({ value: '00:00', label: '00:00' })
    expect(options[1]).toEqual({ value: '00:15', label: '00:15' })
    expect(options[4]).toEqual({ value: '01:00', label: '01:00' })
    expect(options.at(-1)).toEqual({ value: '23:45', label: '23:45' })
  })
})

describe('parseTime', () => {
  test('a wall clock time normalises to HH:MM', () => {
    expect(parseTime('19:00')).toBe('19:00')
    expect(parseTime('9:30')).toBe('09:30')
    expect(parseTime('0:05')).toBe('00:05')
    expect(parseTime('23:59')).toBe('23:59')
  })

  test('anything that is not a wall clock time is null', () => {
    expect(parseTime('')).toBeNull()
    expect(parseTime('1900')).toBeNull()
    expect(parseTime('19:5')).toBeNull()
    expect(parseTime('24:00')).toBeNull()
    expect(parseTime('19:60')).toBeNull()
    expect(parseTime('ab:cd')).toBeNull()
  })

  test('surrounding whitespace is ignored', () => {
    expect(parseTime(' 19:00 ')).toBe('19:00')
  })
})
