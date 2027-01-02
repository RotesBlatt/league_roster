import { describe, expect, test } from 'bun:test'
import { deriveOutcome, deriveScore, summarize, type TypeSummary } from '@lol/shared'
import {
  bilanzRange,
  bilanzRows,
  DEFAULT_WINDOW_DAYS,
  defaultMatchdayId,
  filterByRange,
  formatDayLabel,
  outcomeBadge,
  rolesAssigned,
  scoreText,
  splitByUpcoming,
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
  test('90 days back from the team’s today, and open-ended into the future', () => {
    expect(DEFAULT_WINDOW_DAYS).toBe(90)
    // no upper bound: a scheduled matchday must stay visible (§13) and count as unplayed (§10.2)
    expect(bilanzRange('2026-03-01')).toEqual({ from: '2025-12-02', to: null })
  })

  test('the window crosses a year end and a leap day without drifting', () => {
    expect(bilanzRange('2025-01-31', 31).from).toBe('2025-01-01')
    expect(bilanzRange('2024-03-01', 2).from).toBe('2024-02-29')
  })
})

describe('labels (§10.1, §16)', () => {
  test('a score is wins:losses', () => {
    expect(scoreText({ wins: 2, losses: 1 })).toBe('2:1')
    expect(scoreText({ wins: 0, losses: 0 })).toBe('0:0')
  })

  test('W / D / L in the UI, and an unplayed matchday says so', () => {
    expect(outcomeBadge('win')).toMatchObject({ short: 'W', label: 'Win' })
    expect(outcomeBadge('draw')).toMatchObject({ short: 'D', label: 'Draw' })
    expect(outcomeBadge('loss')).toMatchObject({ short: 'L', label: 'Loss' })
    expect(outcomeBadge('incomplete').label).toBe('unplayed')
  })

  test('outcomes carry a tone, not a [PERSON_NAME] colour name', () => {
    expect(outcomeBadge('win').tone).toBe('success')
    expect(outcomeBadge('loss').tone).toBe('danger')
    expect(outcomeBadge('draw').tone).toBe('muted')
    expect(outcomeBadge('incomplete').tone).toBe('muted')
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
    expect(typeLabel('other', null)).toBe('Other')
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
    expect(row?.matchesText).toBe('1 W · 1 D · 2 L')
    expect(row?.gamesText).toBe('4 : 5')
    expect(row?.winrateText).toBe('44 %')
    // the numeric ratio feeds the UI's winrate bar; null when nothing was played (§10.3)
    expect(row?.winrate).toBeCloseTo(4 / 9)
    // unplayed matchdays are visible as a footnote, not counted as losses (§10.2)
    expect(row?.unplayedText).toBe('3 unplayed')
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

  test('an open-ended range keeps a matchday that has not been played yet', () => {
    const withUpcoming = [...rows, { playDate: '2026-12-05' }]
    const kept = filterByRange(withUpcoming, bilanzRange('2026-03-01')).map((row) => row.playDate)
    // the future row survives; the row older than the window still does not
    expect(kept).toContain('2026-12-05')
    expect(kept).not.toContain('2025-11-30')
  })
})

/**
 * The one-page layout's rules (matchdays.md §10.4, §13): what is "anstehend", which matchday opens
 * by default, and whether the scouting panel is complete. Pure, because each is a one-line rule
 * that is easy to get subtly wrong (an archived row that is still in the future, a coach without a
 * role, a team with only past matchdays).
 */
describe('splitByUpcoming (§13)', () => {
  const today = '2026-12-01'
  const rows = [
    { id: 'past', playDate: '2026-11-24', status: 'played' },
    { id: 'today', playDate: '2026-12-01', status: 'scheduled' },
    { id: 'future', playDate: '2026-12-08', status: 'scheduled' },
    { id: 'archivedFuture', playDate: '2026-12-15', status: 'archived' },
  ]

  test('today counts as upcoming — the 19:00 scrim at 21:00 is what you are playing (§13)', () => {
    const { upcoming } = splitByUpcoming(rows, today)
    expect(upcoming.map((row) => row.id)).toEqual(['today', 'future'])
  })

  test('an archived future row is not "anstehend": archiving is the human decision to freeze it', () => {
    const { past } = splitByUpcoming(rows, today)
    expect(past.map((row) => row.id)).toEqual(['archivedFuture', 'past'])
  })
})

describe('defaultMatchdayId / rolesAssigned (§6, §14)', () => {
  const rows = [
    { id: 'old', playDate: '2026-11-01', status: 'played' },
    { id: 'next', playDate: '2026-12-08', status: 'scheduled' },
    { id: 'later', playDate: '2026-12-15', status: 'scheduled' },
  ]

  test('the next upcoming matchday opens by default', () => {
    expect(defaultMatchdayId(rows, '2026-12-01')).toBe('next')
  })

  test('with nothing upcoming, the newest past one does', () => {
    expect(defaultMatchdayId(rows, '2027-01-01')).toBe('later')
  })

  test('an empty list selects nothing', () => {
    expect(defaultMatchdayId([], '2026-12-01')).toBeNull()
  })

  test('roles count as assigned only when every player has one — a coach needs none (§6.1)', () => {
    expect(
      rolesAssigned([
        { kind: 'player', position: 'TOP' },
        { kind: 'coach', position: null },
      ]),
    ).toBe(true)
    expect(
      rolesAssigned([
        { kind: 'player', position: 'TOP' },
        { kind: 'player', position: null },
      ]),
    ).toBe(false)
    // an empty roster is not "all assigned"
    expect(rolesAssigned([])).toBe(false)
  })
})

describe('formatDayLabel (§7)', () => {
  test('a calendar date keeps its own weekday, whatever the reader’s zone', () => {
    // 2026-12-06 is a Sunday; formatting in the browser's zone could call it Saturday
    expect(formatDayLabel('2026-12-06', 'en')).toBe('Sun 06 Dec')
    expect(formatDayLabel('2026-12-06', 'de')).toBe('So., 06. Dez.')
  })

  test('a value that is not a date comes back unchanged instead of "Invalid Date"', () => {
    expect(formatDayLabel('morgen', 'en')).toBe('morgen')
    expect(formatDayLabel('morgen', 'de')).toBe('morgen')
  })
})
