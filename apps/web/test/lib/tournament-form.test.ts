import { describe, expect, test } from 'bun:test'
import {
  codeStatus,
  TOURNAMENT_KIND_LABELS,
  validateTournamentDraft,
} from '../../src/lib/matches/tournament-form.ts'

/**
 * Recording a tournament code (match-history.md §4.7).
 *
 * A **member** action, like entering a match by hand (§10.14) — so the form has to be forgiving and
 * say what went wrong, not just refuse. The rules live here rather than in the component for the
 * usual reason: a component cannot be tested without rendering it, and this is the part that decides
 * what the server is asked.
 */

describe('validateTournamentDraft', () => {
  test('a code and a label are enough; the name is optional', () => {
    const result = validateTournamentDraft({ code: 'EUW1-2b1a-4c3d', kind: 'tournament', name: '' })

    expect(result).toEqual({
      ok: true,
      body: { code: 'EUW1-2b1a-4c3d', kind: 'tournament' },
    })
  })

  test('whitespace around the code is trimmed — a paste usually carries some', () => {
    const result = validateTournamentDraft({ code: '  EUW1-2b1a-4c3d \n', kind: 'scrim', name: '' })

    expect(result).toMatchObject({ ok: true, body: { code: 'EUW1-2b1a-4c3d' } })
  })

  test('a name is passed through when given, and dropped when blank', () => {
    expect(
      validateTournamentDraft({ code: 'EUW1-1', kind: 'tournament', name: ' Prime League ' }),
    ).toMatchObject({ ok: true, body: { name: 'Prime League' } })

    expect(validateTournamentDraft({ code: 'EUW1-1', kind: 'tournament', name: '   ' })).toEqual({
      ok: true,
      body: { code: 'EUW1-1', kind: 'tournament' },
    })
  })

  test('a blank code is refused before the server has to say so', () => {
    const result = validateTournamentDraft({ code: '   ', kind: 'tournament', name: '' })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems.join(' ')).toContain('code')
  })

  test('the three labels are the only ones a code block can have', () => {
    expect(Object.keys(TOURNAMENT_KIND_LABELS).sort()).toEqual(['practice', 'scrim', 'tournament'])
  })
})

describe('codeStatus', () => {
  test('a code we have never been able to query says so plainly', () => {
    // `lastCheckedAt === null` means no key could query it yet — not "there are no games" (§4.7)
    expect(codeStatus({ code: 'EUW1-1', lastCheckedAt: null, lastGameId: null })).toBe(
      'Not checked yet',
    )
  })

  test('a checked code reports what the last poll found', () => {
    expect(
      codeStatus({
        code: 'EUW1-1',
        lastCheckedAt: '2026-11-27T12:00:00.000Z',
        lastGameId: 7123456789,
      }),
    ).toBe('Checked · newest game 7123456789')

    expect(
      codeStatus({ code: 'EUW1-1', lastCheckedAt: '2026-11-27T12:00:00.000Z', lastGameId: null }),
    ).toBe('Checked · no games yet')
  })
})
