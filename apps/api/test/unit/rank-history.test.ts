import { describe, expect, test } from 'bun:test'
import {
  decideRankHistoryChanges,
  type RankHistoryLatest,
  type RankHistorySnapshot,
} from '../../src/lib/rank-history.ts'

const now = new Date('2026-12-28T12:00:00.000Z')

const GOLD_II_45 = { tier: 'GOLD', division: 'II', lp: 45 } as const
const MASTER_120 = { tier: 'MASTER', division: null, lp: 120 } as const

function snapshot(overrides: Partial<RankHistorySnapshot> = {}): RankHistorySnapshot {
  return {
    soloTier: 'GOLD',
    soloDivision: 'II',
    soloLP: 45,
    flexTier: null,
    flexDivision: null,
    flexLP: null,
    ranked5Tier: null,
    ranked5Division: null,
    ranked5LP: null,
    ...overrides,
  }
}

const latest = (rows: RankHistoryLatest): RankHistoryLatest => rows

describe('decideRankHistoryChanges', () => {
  test('an unchanged rank writes nothing', () => {
    expect(
      decideRankHistoryChanges({
        latest: latest({ solo: GOLD_II_45 }),
        snapshot: snapshot(),
        now,
      }),
    ).toEqual([])
  })

  test('an LP-only change writes a row for that queue', () => {
    expect(
      decideRankHistoryChanges({
        latest: latest({ solo: GOLD_II_45 }),
        snapshot: snapshot({ soloLP: 60 }),
        now,
      }),
    ).toEqual([{ queue: 'solo', tier: 'GOLD', division: 'II', lp: 60, recordedAt: now }])
  })

  test('a tier or division change writes a row', () => {
    expect(
      decideRankHistoryChanges({
        latest: latest({ solo: GOLD_II_45 }),
        snapshot: snapshot({ soloTier: 'PLATINUM', soloDivision: 'IV' }),
        now,
      }),
    ).toEqual([{ queue: 'solo', tier: 'PLATINUM', division: 'IV', lp: 45, recordedAt: now }])
  })

  test('queues are independent: only the changed queue gets a row', () => {
    expect(
      decideRankHistoryChanges({
        latest: latest({ solo: GOLD_II_45, flex: MASTER_120 }),
        snapshot: snapshot({
          flexTier: 'MASTER',
          flexDivision: null,
          flexLP: 145,
        }),
        now,
      }),
    ).toEqual([{ queue: 'flex', tier: 'MASTER', division: null, lp: 145, recordedAt: now }])
  })

  test('ranked to unranked writes a row with every rank field null', () => {
    expect(
      decideRankHistoryChanges({
        latest: latest({ solo: GOLD_II_45 }),
        snapshot: snapshot({ soloTier: null, soloDivision: null, soloLP: null }),
        now,
      }),
    ).toEqual([{ queue: 'solo', tier: null, division: null, lp: null, recordedAt: now }])
  })

  test('unranked to ranked writes a normal row', () => {
    const unranked = { tier: null, division: null, lp: null } as const
    expect(
      decideRankHistoryChanges({
        latest: latest({ solo: unranked }),
        snapshot: snapshot(),
        now,
      }),
    ).toEqual([{ queue: 'solo', tier: 'GOLD', division: 'II', lp: 45, recordedAt: now }])
  })

  test('an account with no history records its first ranked state', () => {
    expect(
      decideRankHistoryChanges({
        latest: latest({}),
        snapshot: snapshot({ flexTier: 'MASTER', flexDivision: null, flexLP: 0 }),
        now,
      }),
    ).toEqual([
      { queue: 'solo', tier: 'GOLD', division: 'II', lp: 45, recordedAt: now },
      { queue: 'flex', tier: 'MASTER', division: null, lp: 0, recordedAt: now },
    ])
  })

  test('an account that has never been ranked gets no row for unranked', () => {
    expect(
      decideRankHistoryChanges({
        latest: latest({}),
        snapshot: snapshot({ soloTier: null, soloDivision: null, soloLP: null }),
        now,
      }),
    ).toEqual([])
  })

  test('unranked staying unranked writes nothing', () => {
    const unranked = { tier: null, division: null, lp: null } as const
    expect(
      decideRankHistoryChanges({
        latest: latest({ solo: unranked }),
        snapshot: snapshot({ soloTier: null, soloDivision: null, soloLP: null }),
        now,
      }),
    ).toEqual([])
  })
})
