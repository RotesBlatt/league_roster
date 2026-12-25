import { describe, expect, test } from 'bun:test'
import {
  canDeleteMatchday,
  canEditMatchday,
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

/**
 * Who may touch a matchday (matchdays.md §12). The split is at *destructive*, not at *create*:
 * adding is cheap to undo, deleting a three-game scrim with VOD links is not.
 *
 * Pure and shared because the SPA needs the same answer to decide which buttons to render — a
 * second copy of the rule in the UI is how "the button exists but 403s" happens.
 */
describe('matchday ownership (§12)', () => {
  const captain = { userId: 'u-captain', createdBy: 'u-creator', isCaptain: true }
  const creator = { userId: 'u-creator', createdBy: 'u-creator', isCaptain: false }
  const member = { userId: 'u-member', createdBy: 'u-creator', isCaptain: false }

  test('the creator and the captain may delete; another member may not', () => {
    expect(canDeleteMatchday(creator)).toBe(true)
    expect(canDeleteMatchday(captain)).toBe(true)
    expect(canDeleteMatchday(member)).toBe(false)
  })

  test('a matchday whose creator left is the captain’s to delete — createdBy is set-null (§3)', () => {
    expect(canDeleteMatchday({ ...member, createdBy: null })).toBe(false)
    expect(canDeleteMatchday({ ...captain, createdBy: null })).toBe(true)
  })

  test('any member edits a live matchday (§12) — creation is open, deletion is owned', () => {
    expect(canEditMatchday({ ...member, status: 'scheduled' })).toBe(true)
    expect(canEditMatchday({ ...member, status: 'played' })).toBe(true)
  })

  test('an archived matchday is frozen for everyone — even a captain unarchives first', () => {
    expect(canEditMatchday({ ...member, status: 'archived' })).toBe(false)
    expect(canEditMatchday({ ...captain, status: 'archived' })).toBe(false)
  })
})
