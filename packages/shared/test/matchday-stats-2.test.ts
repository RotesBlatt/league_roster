import { describe, expect, test } from 'bun:test'
import type { EnemyKind, GameResult } from '../src/matchday.ts'
import { sortEnemyPlayers, summarize } from '../src/matchday-stats.ts'
import { ROLES, type Role } from '../src/team.ts'

const game = (result: GameResult | null) => ({ result })

/** Minimal match shape `summarize` reads. */
const match = (
  type: string,
  bestOf: number,
  results: (GameResult | null)[],
  status: 'scheduled' | 'played' | 'archived' = 'played',
) => ({ type, bestOf, status, games: results.map(game) })

describe('summarize', () => {
  test('segregates by type — a scrim win is not a league win (§10.2)', () => {
    const result = summarize([
      match('scrim', 3, ['win', 'win', null]),
      match('ace_league', 1, ['loss']),
    ])
    expect(Object.keys(result).sort()).toEqual(['ace_league', 'scrim'])
    expect(result.scrim!.matches.win).toBe(1)
    expect(result.ace_league!.matches.loss).toBe(1)
    expect(result.scrim!.games.loss).toBe(0)
  })

  test('counts match outcomes and game records separately (§10.1)', () => {
    const result = summarize([match('scrim', 3, ['win', 'win', null])])
    expect(result.scrim!.matches).toEqual({ win: 1, draw: 0, loss: 0, unplayed: 0 })
    expect(result.scrim!.games).toEqual({ win: 2, loss: 0, played: 2 })
  })

  test('a 2:0 and a 2:1 are one match win each but different game records', () => {
    const result = summarize([
      match('scrim', 3, ['win', 'win', null]),
      match('scrim', 3, ['win', 'loss', 'win']),
    ])
    expect(result.scrim!.matches.win).toBe(2)
    // 2 wins in the 2:0 plus 2 wins in the 2:1, and the single loss
    expect(result.scrim!.games).toEqual({ win: 4, loss: 1, played: 5 })
  })

  test('unrecorded games are not losses (§10.2)', () => {
    const result = summarize([match('scrim', 3, ['win', null, null])])
    expect(result.scrim!.games).toEqual({ win: 1, loss: 0, played: 1 })
    expect(result.scrim!.matches.unplayed).toBe(1) // 1:0 of a Bo3 is incomplete
  })

  test('a scheduled matchday with zero games is unplayed, never a loss', () => {
    const result = summarize([match('scrim', 3, [], 'scheduled')])
    expect(result.scrim!.matches).toEqual({ win: 0, draw: 0, loss: 0, unplayed: 1 })
    expect(result.scrim!.games).toEqual({ win: 0, loss: 0, played: 0 })
  })

  test('zero games is null winrate, not 0 (§10.3)', () => {
    const result = summarize([match('scrim', 3, [], 'scheduled')])
    expect(result.scrim!.gameWinrate).toBeNull()
  })

  test('winrate is the games ratio, unrounded — rounding happens once, at render', () => {
    const result = summarize([match('scrim', 3, ['win', 'loss', 'win'])])
    expect(result.scrim!.gameWinrate).toBeCloseTo(2 / 3)
  })

  test('a 1:1 Bo2 is a draw in the match counts', () => {
    const result = summarize([match('scrim', 2, ['win', 'loss'])])
    expect(result.scrim!.matches).toEqual({ win: 0, draw: 1, loss: 0, unplayed: 0 })
  })

  test('an empty list summarizes to nothing, not a crash', () => {
    expect(summarize([])).toEqual({})
  })
})

describe('sortEnemyPlayers', () => {
  const row = (position: Role | null, kind: EnemyKind) => ({
    position,
    kind,
  })

  test('players sort in ROLES order', () => {
    const sorted = sortEnemyPlayers([
      row('SUP', 'player'),
      row('TOP', 'player'),
      row('MID', 'player'),
      row('JGL', 'player'),
      row('ADC', 'player'),
    ])
    expect(sorted.map((r) => r.position)).toEqual([...ROLES])
  })

  test('unassigned players come after assigned ones', () => {
    const sorted = sortEnemyPlayers([row(null, 'player'), row('MID', 'player')])
    expect(sorted.map((r) => r.position)).toEqual(['MID', null])
  })

  test('subs come after all players, even with a role', () => {
    const sorted = sortEnemyPlayers([row('TOP', 'sub'), row('SUP', 'player')])
    expect(sorted.map((r) => r.kind)).toEqual(['player', 'sub'])
  })

  test('subs keep ROLES order among themselves', () => {
    const sorted = sortEnemyPlayers([row('ADC', 'sub'), row('JGL', 'sub')])
    expect(sorted.map((r) => r.position)).toEqual(['JGL', 'ADC'])
  })

  test('the coach is last', () => {
    const sorted = sortEnemyPlayers([row(null, 'coach'), row('MID', 'player')])
    expect(sorted.map((r) => r.kind)).toEqual(['player', 'coach'])
  })

  test('equal keys keep their input order (stable)', () => {
    const a = { id: 'a', position: 'MID', kind: 'player' } as const
    const b = { id: 'b', position: 'MID', kind: 'player' } as const
    const sorted = sortEnemyPlayers([a, b])
    expect(sorted.map((r) => r.id)).toEqual(['a', 'b'])
  })

  test('does not mutate the input', () => {
    const input = [row('SUP', 'player'), row('TOP', 'player')]
    sortEnemyPlayers(input)
    expect(input.map((r) => r.position)).toEqual(['SUP', 'TOP'])
  })
})
