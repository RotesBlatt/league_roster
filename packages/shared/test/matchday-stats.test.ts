import { describe, expect, test } from 'bun:test'
import type { GameResult } from '../src/matchday.ts'
import { deriveOutcome, deriveScore, isSeriesComplete } from '../src/matchday-stats.ts'

/** Minimal game shape the derivations read — the schema row is a superset. */
const game = (result: GameResult | null) => ({ result })
const games = (...results: (GameResult | null)[]) => results.map(game)

describe('deriveScore', () => {
  test('counts wins, losses and played games — nothing else (§4)', () => {
    expect(deriveScore(games('win', 'loss', 'win'))).toEqual({ wins: 2, losses: 1, played: 3 })
  })

  test('zero games is zeroes, not an error', () => {
    expect(deriveScore([])).toEqual({ wins: 0, losses: 0, played: 0 })
  })

  test('unrecorded games (result NULL) are not counted as played', () => {
    expect(deriveScore(games('win', null, null))).toEqual({ wins: 1, losses: 0, played: 1 })
  })

  test('games cannot draw — there is no draws field to get wrong', () => {
    const score = deriveScore(games('win', 'loss'))
    expect(Object.keys(score).sort()).toEqual(['losses', 'played', 'wins'])
  })
})

describe('isSeriesComplete', () => {
  test('a Bo3 is complete at 2 wins, without playing game 3', () => {
    expect(isSeriesComplete({ bestOf: 3 }, games('win', 'win', null))).toBe(true)
  })

  test('a Bo3 at 1:1 is not complete', () => {
    expect(isSeriesComplete({ bestOf: 3 }, games('win', 'loss', null))).toBe(false)
  })

  test('a Bo2 at 1:1 is complete — all games played', () => {
    expect(isSeriesComplete({ bestOf: 2 }, games('win', 'loss'))).toBe(true)
  })

  test('a Bo1 is complete with its single game', () => {
    expect(isSeriesComplete({ bestOf: 1 }, games('loss'))).toBe(true)
    expect(isSeriesComplete({ bestOf: 1 }, games(null))).toBe(false)
  })

  test('an aborted series (fewer rows than bestOf) is incomplete', () => {
    expect(isSeriesComplete({ bestOf: 5 }, games('win', 'win'))).toBe(false)
  })

  test('bestOf edited down after the fact still completes the series', () => {
    // 3 wins recorded, bestOf later edited to 3: wins >= ceil(3/2)
    expect(isSeriesComplete({ bestOf: 3 }, games('win', 'win', 'win'))).toBe(true)
  })
})

describe('deriveOutcome', () => {
  test('a scheduled matchday with no games is incomplete', () => {
    expect(deriveOutcome({ bestOf: 3 }, games(null, null, null))).toBe('incomplete')
  })

  test('a live series (2 of 3) is incomplete', () => {
    expect(deriveOutcome({ bestOf: 3 }, games('win', 'loss', null))).toBe('incomplete')
  })

  test('2:0 in a Bo3 is a win', () => {
    expect(deriveOutcome({ bestOf: 3 }, games('win', 'win', null))).toBe('win')
  })

  test('2:1 in a Bo3 is a win', () => {
    expect(deriveOutcome({ bestOf: 3 }, games('win', 'loss', 'win'))).toBe('win')
  })

  test('1:1 in a Bo2 is a draw — draws are real (§4)', () => {
    expect(deriveOutcome({ bestOf: 2 }, games('win', 'loss'))).toBe('draw')
  })

  test('0:2 in a Bo3 is a loss', () => {
    expect(deriveOutcome({ bestOf: 3 }, games('loss', 'loss', null))).toBe('loss')
  })

  test('bestOf edited down: 3 wins under bestOf 3 is still a win, not an overflow', () => {
    expect(deriveOutcome({ bestOf: 3 }, games('win', 'win', 'win'))).toBe('win')
  })
})
