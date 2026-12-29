import { describe, expect, test } from 'bun:test'
import { isTeamEventKind, TEAM_EVENT_KINDS } from '../src/realtime.ts'

/**
 * The closed vocabulary of team events (realtime.md §12). The server publishes these kinds, the
 * client turns them into query invalidations; a payload from a newer API must be ignored, not crash
 * a cached SPA.
 */

describe('TEAM_EVENT_KINDS', () => {
  test('is the families the stream covers', () => {
    expect([...TEAM_EVENT_KINDS]).toEqual([
      'pools',
      'matchdays',
      'match:games',
      'planner',
      'roster',
    ])
  })

  test('has no duplicates', () => {
    expect(new Set(TEAM_EVENT_KINDS).size).toBe(TEAM_EVENT_KINDS.length)
  })
})

describe('isTeamEventKind', () => {
  test('accepts every known kind', () => {
    for (const kind of TEAM_EVENT_KINDS) expect(isTeamEventKind(kind)).toBe(true)
  })

  test('rejects an unknown string, so version skew is ignored rather than a crash', () => {
    expect(isTeamEventKind('draft')).toBe(false)
    expect(isTeamEventKind('match:backfill')).toBe(false)
    expect(isTeamEventKind('')).toBe(false)
  })

  test('rejects non-strings rather than coercing them', () => {
    for (const value of [null, undefined, 1, true, {}, []]) {
      expect(isTeamEventKind(value)).toBe(false)
    }
  })
})
