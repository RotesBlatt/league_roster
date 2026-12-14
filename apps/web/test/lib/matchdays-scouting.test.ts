import { describe, expect, test } from 'bun:test'
import { applyEnemyChange, parseImportInput } from '../../src/lib/matchdays/scouting.ts'

/**
 * The enemy roster's editing rules (matchdays.md §5.3, §5.4, §6).
 *
 * Two of them cannot be expressed by a bare `Select`: a coach has **no position** (§6.1), and a
 * person who has a position is not a coach — so the two fields move each other, and that is a rule,
 * not UI wiring. It lives here, unit tested, instead of in `onChange` handlers.
 */
const player = { position: 'MID' as const, kind: 'player' as const, ignored: false }
const coach = { position: null, kind: 'coach' as const, ignored: false }

describe('applyEnemyChange (§6)', () => {
  test('marking someone a coach clears the position, and both fields are sent', () => {
    expect(applyEnemyChange(player, { kind: 'coach' })).toEqual({
      next: { position: null, kind: 'coach', ignored: false },
      patch: { kind: 'coach', position: null },
    })
  })

  test('giving a coach a position makes them a sub, never a coach with a role', () => {
    expect(applyEnemyChange(coach, { position: 'TOP' })).toEqual({
      next: { position: 'TOP', kind: 'sub', ignored: false },
      patch: { position: 'TOP', kind: 'sub' },
    })
  })

  test('a plain role change on a player sends only the role', () => {
    expect(applyEnemyChange(player, { position: 'JGL' })).toEqual({
      next: { position: 'JGL', kind: 'player', ignored: false },
      patch: { position: 'JGL' },
    })
  })

  test('hiding an account sends only the flag (§5.4)', () => {
    expect(applyEnemyChange(player, { ignored: true })).toEqual({
      next: { position: 'MID', kind: 'player', ignored: true },
      patch: { ignored: true },
    })
  })

  test('a change that changes nothing produces an empty patch, so the caller sends nothing', () => {
    expect(applyEnemyChange(player, { position: 'MID' }).patch).toEqual({})
    expect(applyEnemyChange(coach, { kind: 'coach' }).patch).toEqual({})
  })

  test('clearing a position is a change a player may make', () => {
    expect(applyEnemyChange(player, { position: null })).toEqual({
      next: { position: null, kind: 'player', ignored: false },
      patch: { position: null },
    })
  })
})

describe('parseImportInput (§5.2, §17.3)', () => {
  const url =
    'https://op.gg/de/lol/multisearch/euw2?summoners=Chimmi+Changa%23POA%2CEkstase%237575%2CJeremylord%23lord%2CKhalid+Kashmir%23187%2CSamuRat%23G314'

  test('an op.gg link is parsed as a multisearch URL', () => {
    const result = parseImportInput(url)
    expect('accounts' in result && result.accounts.map((a) => a.tagLine)).toEqual([
      'POA',
      '7575',
      'lord',
      '187',
      'G314',
    ])
    expect('accounts' in result && result.platformHint).toBe('euw2')
  })

  test('a plain list of Name#TAG works — what people have after asking in Discord', () => {
    const result = parseImportInput('Chimmi Changa#POA\nEkstase#7575')
    expect('accounts' in result && result.accounts).toHaveLength(2)
  })

  test('empty input asks for something instead of importing nothing', () => {
    expect(parseImportInput('   ')).toEqual({ error: 'No accounts given.' })
  })

  test('a non-op.gg link is refused with the parser’s own sentence (§5.2)', () => {
    const result = parseImportInput('https://example.com/roster')
    expect('error' in result).toBe(true)
  })
})
