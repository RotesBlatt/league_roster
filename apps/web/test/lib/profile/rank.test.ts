import { describe, expect, test } from 'bun:test'
import { TIERS } from '@lol/shared'
import {
  levelLabel,
  QUEUE_SHORT_LABELS,
  rankLabel,
  rankLpLabel,
  rankLpText,
  rankQueueLabel,
  ranksToShow,
  TIER_COLORS,
} from '../../../src/lib/profile/rank.ts'

/**
 * Rank display is a pure mapping, so it is tested without a DOM: Riot's `GOLD`/`II` becomes
 * "Gold II", and the three divisionless tiers must never grow an "I" back (riot-api.md §6).
 */
describe('rankLabel', () => {
  test('a normal tier reads as tier and division', () => {
    expect(rankLabel({ tier: 'GOLD', division: 'II', lp: 0 })).toBe('Gold II')
    expect(rankLabel({ tier: 'IRON', division: 'IV', lp: 0 })).toBe('Iron IV')
  })

  test('Master and above read as the tier alone — there is no division to show', () => {
    expect(rankLabel({ tier: 'MASTER', division: null, lp: 0 })).toBe('Master')
    expect(rankLabel({ tier: 'GRANDMASTER', division: null, lp: 0 })).toBe('Grandmaster')
    expect(rankLabel({ tier: 'CHALLENGER', division: null, lp: 0 })).toBe('Challenger')
  })
})

describe('TIER_COLORS', () => {
  test('every tier has a colour, so no rank renders grey by accident', () => {
    for (const tier of TIERS) expect(TIER_COLORS[tier].length).toBeGreaterThan(0)
  })
})

describe('rankQueueLabel', () => {
  test('a badge says which queue the rank is from — solo and flex are different facts', () => {
    expect(rankQueueLabel('solo', { tier: 'GOLD', division: 'II', lp: 0 })).toBe('Solo Gold II')
    expect(rankQueueLabel('flex', { tier: 'SILVER', division: 'IV', lp: 0 })).toBe('Flex Silver IV')
  })

  test('the divisionless tiers keep their short queue word too', () => {
    expect(rankQueueLabel('solo', { tier: 'CHALLENGER', division: null, lp: 0 })).toBe(
      'Solo Challenger',
    )
  })

  test('every queue has a short label a badge can fit', () => {
    for (const label of Object.values(QUEUE_SHORT_LABELS)) {
      expect(label.length).toBeLessThanOrEqual(4)
    }
  })
})

/**
 * Which ranks a card shows, tested without a DOM. The rules that matter: a divisionless tier
 * is not a division of null, and an unverified account shows no level rather than a fake one.
 */
describe('ranksToShow', () => {
  test('solo leads, flex follows, and each rank carries its queue', () => {
    expect(
      ranksToShow({
        solo: { tier: 'GOLD', division: 'II', lp: 0 },
        flex: { tier: 'SILVER', division: 'IV', lp: 0 },
        ranked5: null,
      }),
    ).toEqual([
      { queue: 'solo', rank: { tier: 'GOLD', division: 'II', lp: 0 } },
      { queue: 'flex', rank: { tier: 'SILVER', division: 'IV', lp: 0 } },
    ])
  })

  test('Ranked 5v5 follows flex', () => {
    expect(
      ranksToShow({
        solo: { tier: 'GOLD', division: 'II', lp: 45 },
        flex: { tier: 'SILVER', division: 'IV', lp: 12 },
        ranked5: { tier: 'PLATINUM', division: 'IV', lp: 96 },
      }),
    ).toEqual([
      { queue: 'solo', rank: { tier: 'GOLD', division: 'II', lp: 45 } },
      { queue: 'flex', rank: { tier: 'SILVER', division: 'IV', lp: 12 } },
      { queue: 'ranked5', rank: { tier: 'PLATINUM', division: 'IV', lp: 96 } },
    ])
  })

  test('absent queues are dropped, not rendered as blanks', () => {
    expect(ranksToShow({ solo: null, flex: null, ranked5: null })).toEqual([])
    expect(
      ranksToShow({ solo: { tier: 'MASTER', division: null, lp: 0 }, flex: null, ranked5: null }),
    ).toEqual([{ queue: 'solo', rank: { tier: 'MASTER', division: null, lp: 0 } }])
  })
})

describe('Master+ LP', () => {
  test('only Master, Grandmaster and Challenger expose an LP label', () => {
    expect(rankLpLabel({ tier: 'MASTER', division: null, lp: 120 })).toBe('120 LP')
    expect(rankLpLabel({ tier: 'GRANDMASTER', division: null, lp: 0 })).toBe('0 LP')
    expect(rankLpLabel({ tier: 'CHALLENGER', division: null, lp: 900 })).toBe('900 LP')
    expect(rankLpLabel({ tier: 'DIAMOND', division: 'I', lp: 99 })).toBeNull()
    expect(rankLpLabel({ tier: 'MASTER', division: null, lp: null })).toBeNull()
  })

  test('the inspector shows the LP text for every tier', () => {
    expect(rankLpText({ tier: 'DIAMOND', division: 'II', lp: 45 })).toBe('45 LP')
    expect(rankLpText({ tier: 'MASTER', division: null, lp: 120 })).toBe('120 LP')
    expect(rankLpText({ tier: 'GOLD', division: 'II', lp: null })).toBeNull()
  })

  test('the badge label includes LP only when asked and the rank is Master+', () => {
    const master = { tier: 'MASTER' as const, division: null, lp: 120 }
    expect(rankQueueLabel('solo', master, true)).toBe('Solo Master 120 LP')
    expect(rankQueueLabel('solo', master)).toBe('Solo Master')
    expect(rankQueueLabel('solo', { tier: 'GOLD', division: 'II', lp: 45 }, true)).toBe(
      'Solo Gold II',
    )
  })
})

describe('levelLabel', () => {
  test('a fetched snapshot shows the level', () => {
    expect(levelLabel({ fetchedAt: 1, summonerLevel: 512 })).toBe('Level 512')
  })

  test('no snapshot (unverified) shows nothing — not "Level null"', () => {
    expect(levelLabel({ fetchedAt: null, summonerLevel: null })).toBeNull()
    expect(levelLabel({ fetchedAt: null, summonerLevel: 512 })).toBeNull()
  })

  test('a partial lookup fetched no level, so nothing is claimed', () => {
    expect(levelLabel({ fetchedAt: 1, summonerLevel: null })).toBeNull()
  })
})
