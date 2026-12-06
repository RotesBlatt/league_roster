import { describe, expect, test } from 'bun:test'
import {
  ENEMY_KINDS,
  GAME_RESULTS,
  GAME_SIDES,
  MATCHDAY_STATUSES,
  MATCHDAY_TYPES,
  RESULT_SOURCES,
} from '../src/matchday.ts'

/**
 * The matchdays vocabulary (matchdays.md §3, §16). These arrays generate the schema's CHECK
 * constraints, so the exact spelling is the contract — a typo here is a migration, not a bug.
 */
describe('matchdays vocabulary', () => {
  test('MATCHDAY_TYPES covers the two big leagues plus the labelled escape hatch', () => {
    expect(MATCHDAY_TYPES).toEqual(['scrim', 'ace_league', 'prime_league', 'other'])
  })

  test('MATCHDAY_STATUSES is scheduled → played → archived', () => {
    expect(MATCHDAY_STATUSES).toEqual(['scheduled', 'played', 'archived'])
  })

  test('GAME_RESULTS are win/loss — games cannot draw (§16)', () => {
    expect(GAME_RESULTS).toEqual(['win', 'loss'])
  })

  test('GAME_SIDES are blue/red words, never Riot numbers (§16)', () => {
    expect(GAME_SIDES).toEqual(['blue', 'red'])
  })

  test('RESULT_SOURCES is manual/riot, default manual (§3)', () => {
    expect(RESULT_SOURCES).toEqual(['manual', 'riot'])
  })

  test('ENEMY_KINDS is player/sub/coach (§3)', () => {
    expect(ENEMY_KINDS).toEqual(['player', 'sub', 'coach'])
  })
})
