import { describe, expect, test } from 'bun:test'
import type { ChampionStatDto, MatchGameDto } from '@lol/api/schema-types'
import {
  formatStatsDate,
  formatWinrate,
  formatWinsLosses,
  gameLine,
  minutesLabel,
  playerKpis,
  topChampions,
} from '../../src/lib/matches/stats-view.ts'

/**
 * The stats page's cells (match-history.md §8, §9) — the screenshot's `25.11.2026`, `9 / 5`, `64%`,
 * `1/4/22 KDA · 201 CS · 35 Min · MIDDLE`.
 *
 * Same rule as everywhere else in this feature: a number we do not have renders `–`, never `0`. The
 * page must be able to say "we do not know" without inventing a value.
 */

const game = (overrides: Partial<MatchGameDto> = {}): MatchGameDto =>
  ({
    matchId: 'm1',
    gameStartAt: '2026-11-25T18:04:00.000Z',
    kind: 'flex',
    provenance: 'riot',
    isRemake: false,
    queueId: 440,
    durationSeconds: 2100,
    teamCount: 5,
    player: { userId: 'u1', displayName: 'Joni', account: 'RotesBlatt#401' },
    championId: 103,
    role: 'MID',
    win: true,
    kills: 1,
    deaths: 4,
    assists: 22,
    cs: 201,
    goldEarned: 9000,
    visionScore: 20,
    lane: { partner: null, laneOpponent: null, opponentPartner: null },
    note: null,
    ...overrides,
  }) as MatchGameDto

describe('formatStatsDate', () => {
  test('renders the day, month and year in each locale’s own style', () => {
    expect(formatStatsDate('2026-11-25T18:04:00.000Z', 'en', 'Europe/Berlin')).toBe('25/11/2026')
    expect(formatStatsDate('2026-11-25T18:04:00.000Z', 'de', 'Europe/Berlin')).toBe('25.11.2026')
  })

  test('an unparseable instant is a dash', () => {
    expect(formatStatsDate('nope', 'en')).toBe('–')
    expect(formatStatsDate('nope', 'de')).toBe('–')
  })
})

describe('formatWinrate', () => {
  test('is a whole percent, spaced the way German writes it', () => {
    expect(formatWinrate(64, 'en')).toBe('64%')
    expect(formatWinrate(100, 'en')).toBe('100%')
    expect(formatWinrate(64, 'de')).toBe('64 %')
  })

  test('no games is a dash, not 0%', () => {
    // the single most misleading cell this page could produce
    expect(formatWinrate(null, 'en')).toBe('–')
    expect(formatWinrate(null, 'de')).toBe('–')
  })
})

describe('formatWinsLosses', () => {
  test('is "9 / 5", spaced like the sheet', () => {
    expect(formatWinsLosses(9, 5)).toBe('9 / 5')
    expect(formatWinsLosses(0, 0)).toBe('0 / 0')
  })
})

describe('minutesLabel', () => {
  test('rounds a duration to whole minutes', () => {
    expect(minutesLabel(2100)).toBe('35 Min')
  })

  test('an unknown duration is a dash — a hand-entered row has none', () => {
    expect(minutesLabel(null)).toBe('–')
  })
})

describe('gameLine', () => {
  test('joins KDA, CS, minutes and role in that order', () => {
    expect(gameLine(game(), 'Europe/Berlin')).toContain('1/4/22 KDA')
    expect(gameLine(game(), 'Europe/Berlin')).toContain('201 CS')
    expect(gameLine(game(), 'Europe/Berlin')).toContain('35 Min')
    expect(gameLine(game(), 'Europe/Berlin')).toContain('Mid')
  })

  test('a hand-entered row keeps only what it has — no 0/0/0, no invented minutes', () => {
    const line = gameLine(
      game({ kills: null, deaths: null, assists: null, cs: null, durationSeconds: null }),
      'Europe/Berlin',
    )
    expect(line).not.toContain('KDA')
    expect(line).not.toContain('CS')
    expect(line).not.toContain('Min')
    // the role is still known, so the cell is not empty
    expect(line).toBe('Mid')
  })

  test('nothing known at all is a single dash', () => {
    const line = gameLine(
      game({
        kills: null,
        deaths: null,
        assists: null,
        cs: null,
        durationSeconds: null,
        role: null,
      }),
      'Europe/Berlin',
    )
    expect(line).toBe('–')
  })
})

describe('playerKpis', () => {
  test('turns a player row into the four cards', () => {
    const kpis = playerKpis(
      {
        userId: 'u1',
        displayName: 'Joni',
        role: 'MID',
        isActive: true,
        games: 14,
        wins: 9,
        losses: 5,
        winrate: 64,
        lastPlayedAt: '2026-11-25T18:04:00.000Z',
        champions: [],
      },
      'en',
    )
    expect(kpis).toEqual({
      games: '14',
      winrate: '64%',
      record: '9 / 5',
      lastPlayed: '25/11/2026',
    })
  })

  test('a player with no games shows dashes where a number would be a lie', () => {
    const kpis = playerKpis(
      {
        userId: 'u2',
        displayName: 'New',
        role: null,
        isActive: true,
        games: 0,
        wins: 0,
        losses: 0,
        winrate: null,
        lastPlayedAt: null,
        champions: [],
      },
      'de',
    )
    expect(kpis).toEqual({ games: '0', winrate: '–', record: '0 / 0', lastPlayed: '–' })
  })
})

describe('topChampions', () => {
  const champion = (overrides: Partial<ChampionStatDto> = {}): ChampionStatDto => ({
    championId: 1,
    games: 5,
    wins: 3,
    losses: 2,
    winrate: 60,
    lastPlayedAt: '2026-11-25T18:04:00.000Z',
    ...overrides,
  })

  test('takes the most-played champions first', () => {
    const result = topChampions(
      [champion({ championId: 1, games: 4 }), champion({ championId: 2, games: 9 })],
      1,
    )
    expect(result.top.map((entry) => entry.championId)).toEqual([2])
    expect(result.more).toBe(1)
  })

  test('breaks a games tie by winrate, then by champion id', () => {
    const result = topChampions(
      [
        champion({ championId: 3, games: 5, winrate: 50 }),
        champion({ championId: 2, games: 5, winrate: 70 }),
        champion({ championId: 1, games: 5, winrate: 50 }),
      ],
      3,
    )
    expect(result.top.map((entry) => entry.championId)).toEqual([2, 1, 3])
  })

  test('a null winrate sorts after any real number', () => {
    const result = topChampions(
      [
        champion({ championId: 1, games: 5, winrate: null }),
        champion({ championId: 2, games: 5, winrate: 40 }),
      ],
      2,
    )
    expect(result.top.map((entry) => entry.championId)).toEqual([2, 1])
  })

  test('reports the remainder without listing it', () => {
    const result = topChampions(
      [
        champion({ championId: 1, games: 9 }),
        champion({ championId: 2, games: 7 }),
        champion({ championId: 3, games: 5 }),
        champion({ championId: 4, games: 2 }),
        champion({ championId: 5, games: 1 }),
      ],
      3,
    )
    expect(result.top).toHaveLength(3)
    expect(result.more).toBe(2)
  })

  test('an empty champion list is empty with nothing left over', () => {
    expect(topChampions([], 3)).toEqual({ top: [], more: 0 })
  })
})
