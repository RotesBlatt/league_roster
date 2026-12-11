import { describe, expect, test } from 'bun:test'
import {
  emptyMatchdayDraft,
  formErrors,
  isSubmittable,
  toBody,
  toStartMinute,
  toStartTime,
} from '../../src/lib/matchdays/matchday-form.ts'

/**
 * The create form (matchdays.md §1.1, §7). The wall clock is the model: "19:00 on the 17th" is a
 * statement about local time, so the form takes a date and a time and sends `playDate` +
 * `startMinute` — never an instant that drifts across a DST switch.
 *
 * The client does not invent rules: `formErrors` mirrors the route's own refusals, so a member sees
 * the problem before the round trip rather than after it.
 */
describe('toStartMinute / toStartTime (§7)', () => {
  test('a wall clock time is minutes of the day', () => {
    expect(toStartMinute('19:00')).toBe(1140)
    expect(toStartMinute('00:00')).toBe(0)
    expect(toStartMinute('23:59')).toBe(1439)
    expect(toStartMinute('9:05')).toBe(545)
  })

  test('round-trips, which is what editing a matchday needs', () => {
    for (const time of ['00:00', '09:05', '19:00', '23:59']) {
      const minute = toStartMinute(time)
      expect(minute).not.toBeNull()
      expect(toStartTime(minute as number)).toBe(time)
    }
  })

  test('nonsense is null, never a wrong minute', () => {
    expect(toStartMinute('')).toBeNull()
    expect(toStartMinute('25:00')).toBeNull()
    expect(toStartMinute('19:60')).toBeNull()
    expect(toStartMinute('evening')).toBeNull()
  })
})

describe('the draft and its body (§3)', () => {
  test('an empty draft starts on the team’s today at 19:00, Bo3', () => {
    const draft = emptyMatchdayDraft('2026-12-01')
    expect(draft.playDate).toBe('2026-12-01')
    expect(draft.startTime).toBe('19:00')
    expect(draft.bestOf).toBe('3')
    expect(draft.type).toBe('scrim')
  })

  test('the body is exactly what the route accepts', () => {
    const body = toBody({
      opponentName: '  Anes  ',
      type: 'other',
      typeLabel: '  Wiesbadener Cup ',
      playDate: '2026-12-01',
      startTime: '19:30',
      bestOf: '5',
      multisearchUrl: '  https://op.gg/de/lol/multisearch/euw2?summoners=a%23b  ',
    })
    expect(body).toEqual({
      opponentName: 'Anes',
      type: 'other',
      typeLabel: 'Wiesbadener Cup',
      playDate: '2026-12-01',
      startMinute: 1170,
      bestOf: 5,
      // §19 #8: the link travels with the create body, trimmed — §5.1 stores it verbatim
      multisearchUrl: 'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b',
    })
  })

  test('an empty draft carries an empty link, and a blank one sends null', () => {
    expect(emptyMatchdayDraft('2026-12-01').multisearchUrl).toBe('')
    const body = toBody({ ...emptyMatchdayDraft('2026-12-01'), opponentName: 'Anes' })
    expect(body.multisearchUrl).toBeNull()
  })

  test('a non-labelled type sends typeLabel null, not an empty string', () => {
    const body = toBody({ ...emptyMatchdayDraft('2026-12-01'), opponentName: 'Anes' })
    expect(body.typeLabel).toBeNull()
  })
})

describe('formErrors mirrors the route (§3, §12)', () => {
  const valid = { ...emptyMatchdayDraft('2026-12-01'), opponentName: 'Anes' }

  test('a complete draft has no errors and is submittable', () => {
    expect(formErrors(valid)).toEqual([])
    expect(isSubmittable(valid)).toBe(true)
  })

  test('the opponent is required', () => {
    const errors = formErrors({ ...valid, opponentName: '   ' })
    expect(errors.join(' ')).toContain('Gegner')
    expect(isSubmittable({ ...valid, opponentName: ' ' })).toBe(false)
  })

  test('"other" needs a label — the same rule the route enforces', () => {
    expect(formErrors({ ...valid, type: 'other', typeLabel: ' ' }).join(' ')).toContain(
      'Bezeichnung',
    )
    expect(formErrors({ ...valid, type: 'other', typeLabel: 'Cup' })).toEqual([])
  })

  test('a missing date or time is an error, not midnight', () => {
    expect(formErrors({ ...valid, playDate: '' }).join(' ')).toContain('Datum')
    expect(formErrors({ ...valid, startTime: '' }).join(' ')).toContain('Uhrzeit')
  })

  /**
   * §19 #8: the link is optional, but a filled one has to be an op.gg multisearch URL — the same
   * parser the import route uses, so the member sees the import's own refusal before the paste.
   */
  test('a filled link must parse; empty is fine', () => {
    const good = 'https://op.gg/de/lol/multisearch/euw2?summoners=Chimmi+Changa%23POA'
    expect(formErrors({ ...valid, multisearchUrl: good })).toEqual([])
    expect(formErrors({ ...valid, multisearchUrl: '   ' })).toEqual([])

    const errors = formErrors({ ...valid, multisearchUrl: 'nonsense' })
    expect(errors.length).toBe(1)
    expect(isSubmittable({ ...valid, multisearchUrl: 'nonsense' })).toBe(false)
  })
})
