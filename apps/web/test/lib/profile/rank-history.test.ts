import { describe, expect, test } from 'bun:test'
import {
  RANK_QUEUE_LABELS,
  rankHistoryDateLabel,
  rankHistoryEntryLabel,
  rankHistoryRankLabel,
  rankHistoryShortDateLabel,
} from '../../../src/lib/profile/rank-history.ts'

const at = Date.UTC(2026, 11, 2, 12)

describe('rank history labels', () => {
  test('every queue has a readable legend label', () => {
    expect(RANK_QUEUE_LABELS).toEqual({
      solo: 'Solo',
      flex: 'Flex',
      ranked5: 'Ranked 5v5',
    })
  })

  test('a ranked change shows tier, division and LP from every tier', () => {
    expect(rankHistoryRankLabel({ tier: 'PLATINUM', division: 'IV', lp: 20 })).toBe(
      'Platinum IV · 20 LP',
    )
    expect(rankHistoryRankLabel({ tier: 'MASTER', division: null, lp: 120 })).toBe(
      'Master · 120 LP',
    )
  })

  test('an unranked change says unranked, without a fake LP', () => {
    expect(rankHistoryRankLabel({ tier: null, division: null, lp: null })).toBe('Unranked')
  })

  test('the date is a readable UTC day', () => {
    expect(rankHistoryDateLabel(at, 'en')).toBe('2 Dec 2026')
    expect(rankHistoryDateLabel(at, 'de')).toBe('2. Dez. 2026')
  })

  test('the axis date keeps the day and month only', () => {
    expect(rankHistoryShortDateLabel(at, 'en')).toBe('2 Dec')
    expect(rankHistoryShortDateLabel(at, 'de')).toBe('2. Dez.')
  })

  test('a hover detail names queue, rank, LP and date', () => {
    expect(
      rankHistoryEntryLabel(
        'solo',
        {
          tier: 'PLATINUM',
          division: 'IV',
          lp: 20,
          recordedAt: at,
        },
        'en',
      ),
    ).toBe('Solo · Platinum IV · 20 LP · 2 Dec 2026')
    expect(
      rankHistoryEntryLabel(
        'flex',
        {
          tier: null,
          division: null,
          lp: null,
          recordedAt: at,
        },
        'de',
      ),
    ).toBe('Flex · Unranked · 2. Dez. 2026')
  })
})
