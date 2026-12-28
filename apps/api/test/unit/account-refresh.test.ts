import { describe, expect, test } from 'bun:test'
import { decideRefresh } from '../../src/lib/account-refresh.ts'
import type {
  AccountByPuuidResult,
  RanksResult,
  SummonerResult,
} from '../../src/riot/client.ts'

const now = new Date('2026-12-25T12:00:00.000Z')

const summoner: SummonerResult = {
  ok: true,
  summoner: { summonerLevel: 512, profileIconId: 4568 },
}

const ranks: RanksResult = {
  ok: true,
  ranks: {
    solo: { tier: 'GOLD', division: 'II', lp: 45 },
    flex: { tier: 'MASTER', division: null, lp: 120 },
    ranked5: { tier: 'PLATINUM', division: 'IV', lp: 96 },
  },
}

const account: AccountByPuuidResult = {
  ok: true,
  account: { puuid: 'PUUID-1', gameName: 'New Name', tagLine: 'EUW' },
}

describe('decideRefresh', () => {
  test('all calls succeeded → one full snapshot with LP and ranked5', () => {
    expect(decideRefresh({ summoner, ranks, now })).toEqual({
      ok: true,
      label: null,
      snapshot: {
        summonerLevel: 512,
        profileIconId: 4568,
        soloTier: 'GOLD',
        soloDivision: 'II',
        soloLP: 45,
        flexTier: 'MASTER',
        flexDivision: null,
        flexLP: 120,
        ranked5Tier: 'PLATINUM',
        ranked5Division: 'IV',
        ranked5LP: 96,
        fetchedAt: now,
      },
    })
  })

  test('the daily path also carries the current label for a rename check', () => {
    const decision = decideRefresh({ summoner, ranks, account, now })

    expect(decision.ok && decision.label).toEqual({ gameName: 'New Name', tagLine: 'EUW' })
  })

  test('an unranked answer clears every rank and LP without failing the refresh', () => {
    const unranked: RanksResult = {
      ok: true,
      ranks: { solo: null, flex: null, ranked5: null },
    }
    const decision = decideRefresh({ summoner, ranks: unranked, now })

    expect(decision.ok && decision.snapshot).toMatchObject({
      summonerLevel: 512,
      profileIconId: 4568,
      soloTier: null,
      soloLP: null,
      flexTier: null,
      flexLP: null,
      ranked5Tier: null,
      ranked5LP: null,
    })
  })

  test('any failed call leaves the whole refresh without a snapshot', () => {
    const summonerFailed: SummonerResult = { ok: false, error: { kind: 'timeout' } }
    expect(decideRefresh({ summoner: summonerFailed, ranks, now })).toEqual({
      ok: false,
      error: { kind: 'timeout' },
    })

    const ranksFailed: RanksResult = {
      ok: false,
      error: { kind: 'rate_limited', retryAfterSeconds: 7 },
    }
    expect(decideRefresh({ summoner, ranks: ranksFailed, now })).toEqual({
      ok: false,
      error: { kind: 'rate_limited', retryAfterSeconds: 7 },
    })

    const accountFailed: AccountByPuuidResult = {
      ok: false,
      error: { kind: 'unavailable' },
    }
    expect(decideRefresh({ summoner, ranks, account: accountFailed, now })).toEqual({
      ok: false,
      error: { kind: 'unavailable' },
    })
  })
})
