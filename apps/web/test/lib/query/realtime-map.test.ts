import { describe, expect, test } from 'bun:test'
import { queryKeysForEvent } from '../../../src/lib/query/realtime-map.ts'

/**
 * The kind → query-key map (realtime.md §12). One event invalidates the keys of its family; keys
 * carry the active slug, and an unknown kind from a newer API is ignored instead of crashing.
 */

describe('queryKeysForEvent', () => {
  test('pools invalidates the team’s pools query', () => {
    expect(queryKeysForEvent('pools', 'alpha')).toEqual([['pools', 'alpha']])
  })

  test('matchdays invalidates the list and every detail through the prefix', () => {
    expect(queryKeysForEvent('matchdays', 'alpha')).toEqual([['matchdays', 'alpha']])
  })

  test('match:games invalidates stats, games and backfill', () => {
    expect(queryKeysForEvent('match:games', 'alpha')).toEqual([
      ['stats', 'alpha'],
      ['games', 'alpha'],
      ['match-backfill', 'alpha'],
    ])
  })

  test('planner invalidates the planner and its opened weeks through the prefix', () => {
    expect(queryKeysForEvent('planner', 'alpha')).toEqual([['planner', 'alpha']])
  })

  test('roster invalidates the roster and the members list beside it', () => {
    expect(queryKeysForEvent('roster', 'alpha')).toEqual([
      ['roster', 'alpha'],
      ['members', 'alpha'],
    ])
  })

  test('every key carries the active slug', () => {
    for (const kind of ['pools', 'matchdays', 'match:games', 'planner', 'roster'] as const) {
      for (const key of queryKeysForEvent(kind, 'team-x')) {
        expect(key[1]).toBe('team-x')
      }
    }
  })

  test('an unknown kind is ignored rather than crashing', () => {
    for (const kind of ['draft', 'match:backfill', '', null, 5, {}]) {
      expect(queryKeysForEvent(kind, 'alpha')).toEqual([])
    }
  })
})
