import { describe, expect, test } from 'bun:test'
import {
  normalizeRiotAccountId,
  snapshotFields,
  toRiotAccountDto,
} from '../../src/lib/riot-accounts.ts'

/**
 * A Riot ID is `gameName#tagLine` — a *label*, not an identity (riot-api.md §2). Until validation
 * exists, these rules only keep the label usable: trimmed, present, bounded. Riot's real limits
 * are not copied from memory; the generous bounds below are placeholders to replace with the
 * verified ones when the client lands.
 */
describe('normalizeRiotAccountId', () => {
  test('trims both halves and keeps the case the player typed', () => {
    const { values, problems } = normalizeRiotAccountId({
      gameName: '  Hide on bush ',
      tagLine: ' EUW ',
    })

    expect(problems).toEqual([])
    expect(values).toEqual({ gameName: 'Hide on bush', tagLine: 'EUW' })
  })

  test('a missing game name is a field error', () => {
    const { problems } = normalizeRiotAccountId({ gameName: '   ', tagLine: 'EUW' })

    expect(problems).toEqual([{ field: 'gameName', message: 'Game name is required' }])
  })

  test('a missing tag line is a field error — the Riot ID is not complete without it', () => {
    const { problems } = normalizeRiotAccountId({ gameName: 'Hide on bush', tagLine: '' })

    expect(problems).toEqual([{ field: 'tagLine', message: 'Tag line is required' }])
  })

  test('both halves too long are both reported', () => {
    const { problems } = normalizeRiotAccountId({
      gameName: 'x'.repeat(33),
      tagLine: 'y'.repeat(17),
    })

    expect(problems.map((problem) => problem.field)).toEqual(['gameName', 'tagLine'])
  })

  test('the bounds themselves are accepted', () => {
    const { problems } = normalizeRiotAccountId({
      gameName: 'x'.repeat(32),
      tagLine: 'y'.repeat(16),
    })

    expect(problems).toEqual([])
  })
})

describe('toRiotAccountDto', () => {
  test('exposes the label and main flag, and dates as epoch ms or null', () => {
    // the input is the six exposed fields; `toEqual` below pins that nothing else gets added
    const dto = toRiotAccountDto(
      {
        id: 'acc-1',
        gameName: 'Hide on bush',
        tagLine: 'EUW',
        platform: 'euw1',
        isMain: true,
        verifiedAt: new Date('2026-01-02T03:04:05.000Z'),
        fetchedAt: new Date('2026-01-02T03:04:05.000Z'),
        reResolvedAt: new Date('2026-01-05T06:07:08.000Z'),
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
      },
      null,
    )

    expect(dto).toEqual({
      id: 'acc-1',
      gameName: 'Hide on bush',
      tagLine: 'EUW',
      platform: 'euw1',
      isMain: true,
      verifiedAt: Date.parse('2026-01-02T03:04:05.000Z'),
      fetchedAt: Date.parse('2026-01-02T03:04:05.000Z'),
      reResolvedAt: Date.parse('2026-01-05T06:07:08.000Z'),
      unreadable: false,
      summonerLevel: 512,
      profileIconId: 4568,
      ranks: {
        solo: { tier: 'GOLD', division: 'II', lp: 45 },
        // Master+ has no division; the DTO says so with null, not with a fake "I"
        flex: { tier: 'MASTER', division: null, lp: 120 },
        ranked5: { tier: 'PLATINUM', division: 'IV', lp: 96 },
      },
    })
  })

  test('an account that was never checked is unverified (null), not "unverified since 1970"', () => {
    const dto = toRiotAccountDto(
      {
        id: 'acc-2',
        gameName: 'Smurf',
        tagLine: 'EUW',
        platform: 'euw1',
        isMain: false,
        verifiedAt: null,
        fetchedAt: null,
        reResolvedAt: null,
        summonerLevel: null,
        profileIconId: null,
        soloTier: null,
        soloDivision: null,
        soloLP: null,
        flexTier: null,
        flexDivision: null,
        flexLP: null,
        ranked5Tier: null,
        ranked5Division: null,
        ranked5LP: null,
      },
      null,
    )

    expect(dto.verifiedAt).toBeNull()
    expect(dto.reResolvedAt).toBeNull()
    expect(dto.unreadable).toBe(false)
    expect(dto.isMain).toBe(false)
  })

  test('a stored bad_request marks the account unreadable, not merely unverified', () => {
    const dto = toRiotAccountDto(
      {
        id: 'acc-3',
        gameName: 'RotesBlatt',
        tagLine: '401',
        platform: 'euw1',
        isMain: false,
        verifiedAt: new Date('2026-11-21T21:23:59.000Z'),
        fetchedAt: new Date('2026-11-21T21:23:59.000Z'),
        reResolvedAt: null,
        summonerLevel: 369,
        profileIconId: 657,
        soloTier: null,
        soloDivision: null,
        soloLP: null,
        flexTier: null,
        flexDivision: null,
        flexLP: null,
        ranked5Tier: null,
        ranked5Division: null,
        ranked5LP: null,
      },
      'bad_request',
    )

    // verified then, unreadable now: the UI must offer "re-add", not "unverified"
    expect(dto.verifiedAt).not.toBeNull()
    expect(dto.unreadable).toBe(true)
  })
})

/** The two timestamps have two meanings; that is the whole point of the function (riot-api.md §5). */
describe('snapshotFields', () => {
  const now = new Date('2026-11-21T12:00:00.000Z')

  const account = {
    puuid: 'PUUID-1',
    gameName: 'Hide on bush',
    tagLine: 'EUW',
    summonerLevel: 512,
    profileIconId: 4568,
    ranks: {
      solo: { tier: 'GOLD' as const, division: 'II' as const, lp: 45 },
      flex: { tier: 'MASTER' as const, division: null, lp: 120 },
      ranked5: { tier: 'PLATINUM' as const, division: 'IV' as const, lp: 96 },
    },
  }

  test('a full lookup verifies and stamps fetchedAt with the same moment', () => {
    const fields = snapshotFields({ ok: true, account, partial: false }, now)
    expect(fields.soloLP).toBe(45)
    expect(fields.flexLP).toBe(120)
    expect(fields.ranked5Tier).toBe('PLATINUM')
    expect(fields.ranked5Division).toBe('IV')
    expect(fields.ranked5LP).toBe(96)

    expect(fields).toEqual({
      puuid: 'PUUID-1',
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
      verifiedAt: now,
      fetchedAt: now,
    })
  })

  test('a partial lookup keeps what arrived and stays unverified', () => {
    const partial = snapshotFields(
      { ok: true, account: { ...account, summonerLevel: null }, partial: true },
      now,
    )

    expect(partial.puuid).toBe('PUUID-1')
    expect(partial.summonerLevel).toBeNull()
    expect(partial.fetchedAt).toBe(now)
    expect(partial.verifiedAt).toBeNull()
  })

  test('an unranked player still verifies — no ranks is an answer, not a failure', () => {
    const unranked = snapshotFields(
      {
        ok: true,
        account: { ...account, ranks: { solo: null, flex: null, ranked5: null } },
        partial: false,
      },
      now,
    )

    expect(unranked.verifiedAt).toBe(now)
    expect(unranked.soloTier).toBeNull()
    expect(unranked.soloLP).toBeNull()
    expect(unranked.flexTier).toBeNull()
    expect(unranked.flexLP).toBeNull()
    expect(unranked.ranked5Tier).toBeNull()
    expect(unranked.ranked5LP).toBeNull()
  })
})
