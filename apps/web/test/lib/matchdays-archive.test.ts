import { describe, expect, test } from 'bun:test'
import { deriveOutcome, deriveScore, summarize, type TypeSummary } from '@lol/shared'
import {
  bilanzRange,
  bilanzRows,
  DEFAULT_WINDOW_DAYS,
  filterByRange,
  outcomeBadge,
  scoreText,
  summarizeList,
  typeLabel,
  winrateText,
} from '../../src/lib/matchdays/archive.ts'

/**
 * The archive view's arithmetic (matchdays.md §4, §10). Pure, because every number here is a way to
 * be wrong once and be wrong everywhere: a rounded percentage, an unplayed match counted as a loss,
 * `0 %` instead of `—`, or a window computed from the browser's clock (§7).
 */
describe('the default window (§10.4)', () => {
  test('90 days back, inclusive on both ends, from the team’s today', () => {
    expect(DEFAULT_WINDOW_DAYS).toBe(90)
    expect(bilanzRange('2026-03-01')).toEqual({ from: '2025-12-02', to: '2026-03-01' })
  })

  test('the window crosses a year end and a leap day without drifting', () => {
    expect(bilanzRange('2025-01-31', 31)).toEqual({ from: '2025-01-01', to: '2025-01-31' })
    expect(bilanzRange('2024-03-01', 2)).toEqual({ from: '2024-02-29', to: '2024-03-01' })
  })
})

describe('labels (§10.1, §16)', () => {
  test('a score is wins:losses', () => {
    expect(scoreText({ wins: 2, losses: 1 })).toBe('2:1')
    expect(scoreText({ wins: 0, losses: 0 })).toBe('0:0')
  })

  test('S / U / N in the UI, and an unplayed matchday says so', () => {
    expect(outcomeBadge('win').short).toBe('S')
    expect(outcomeBadge('draw').short).toBe('U')
    expect(outcomeBadge('loss').short).toBe('N')
    expect(outcomeBadge('incomplete').label).toBe('offen')
  })

  test('the games winrate is a percentage of the final ratio, rounded once (§10.3)', () => {
    expect(winrateText(2 / 3)).toBe('67 %')
    expect(winrateText(0.75)).toBe('75 %')
    // 0/0 is not 0 % — it is "no number yet"
    expect(winrateText(null)).toBe('—')
  })

  test('"other" uses its own label, and the three fixed types their own name', () => {
    expect(typeLabel('scrim', null)).toBe('Scrim')
    expect(typeLabel('prime_league', null)).toBe('Prime League')
    expect(typeLabel('other', 'Wiesbadener Cup')).toBe('Wiesbadener Cup')
    // a labelled type whose label was cleared still renders something
    expect(typeLabel('other', null)).toBe('Sonstige')
  })
})

describe('the Bilanz rows (§10.2)', () => {
  const summary = (overrides: Partial<TypeSummary> = {}): TypeSummary => ({
    matches: { win: 1, draw: 0, loss: 0, unplayed: 0 },
    games: { win: 2, loss: 0, played: 2 },
    gameWinrate: 1,
    ...overrides,
  })

  test('one row per type, in vocabulary order, never combined', () => {
    const rows = bilanzRows({
      other: summary(),
      prime_league: summary(),
      scrim: summary(),
    })
    expect(rows.map((row) => row.type)).toEqual(['scrim', 'prime_league', 'other'])
  })

  test('matches and games stay different numbers (§10.1)', () => {
    const [row] = bilanzRows({
      scrim: summary({
        matches: { win: 1, draw: 1, loss: 2, unplayed: 3 },
        games: { win: 4, loss: 5, played: 9 },
        gameWinrate: 4 / 9,
      }),
    })
    expect(row?.matchesText).toBe('1 S · 1 U · 2 N')
    expect(row?.gamesText).toBe('4 : 5')
    expect(row?.winrateText).toBe('44 %')
    // unplayed matchdays are visible as a footnote, not counted as losses (§10.2)
    expect(row?.unplayedText).toBe('3 offen')
  })
})

/**
 * The Bilanz is summed from the list rows' **already derived** score and outcome (§4), so the page
 * needs one request. This test pins that it agrees with `summarize` — two implementations of one
 * rule must not drift.
 */
describe('summarizeList agrees with the shared summarize (§10)', () => {
  test('same numbers, including the unplayed and the 0-game case', () => {
    const games = [
      {
        type: 'scrim',
        status: 'played',
        bestOf: 3,
        games: [{ result: 'win' as const }, { result: 'win' as const }],
      },
      {
        type: 'scrim',
        status: 'scheduled',
        bestOf: 3,
        games: [{ result: null }, { result: null }, { result: null }],
      },
      {
        type: 'prime_league',
        status: 'played',
        bestOf: 2,
        games: [{ result: 'win' as const }, { result: 'loss' as const }],
      },
      { type: 'prime_league', status: 'scheduled', bestOf: 1, games: [{ result: null }] },
    ]

    // the rows a list endpoint would return for exactly those matchdays
    const rows = games.map((match) => ({
      type: match.type,
      status: match.status,
      score: { ...deriveScore(match.games) },
      outcome: deriveOutcome(match, match.games),
    }))

    expect(summarizeList(rows)).toEqual(summarize(games))
  })
})

describe('filterByRange (§10.4)', () => {
  const rows = [{ playDate: '2025-11-30' }, { playDate: '2025-12-02' }, { playDate: '2026-03-01' }]
  const range = bilanzRange('2026-03-01')

  test('bounds are inclusive and older rows drop out', () => {
    expect(filterByRange(rows, range).map((row) => row.playDate)).toEqual([
      '2025-12-02',
      '2026-03-01',
    ])
  })

  test('no range means everything — the "alle" toggle', () => {
    expect(filterByRange(rows, null)).toHaveLength(3)
  })
})
