import { beforeEach, describe, expect, test } from 'bun:test'
import type { ChampionsDto, MatchGameDto, PlayerStatsDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * `PatchStatus` moved out of the app header and onto the Stats page header (ui-rework.md slice 4c):
 * that page is where champion labels actually appear, so the patch fact belongs beside its title.
 */
installApiMock()

// happy-dom has no `document.fonts`; Mantine's autosizing Textarea (opened by "Enter a game")
// subscribes to it on mount.
if (!('fonts' in document)) {
  Object.defineProperty(document, 'fonts', {
    value: {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  })
}

const { StatsPage } = await import('../../src/pages/StatsPage.tsx')

const player = (overrides: Partial<PlayerStatsDto> = {}): PlayerStatsDto => ({
  userId: 'u1',
  displayName: 'Lena',
  role: 'TOP',
  isActive: true,
  games: 34,
  wins: 21,
  losses: 13,
  winrate: 61,
  lastPlayedAt: '2026-11-25T18:04:00.000Z',
  champions: [
    {
      championId: 103,
      games: 9,
      wins: 6,
      losses: 3,
      winrate: 67,
      lastPlayedAt: '2026-11-25T18:04:00.000Z',
    },
    {
      championId: 2,
      games: 6,
      wins: 4,
      losses: 2,
      winrate: 67,
      lastPlayedAt: '2026-11-24T18:04:00.000Z',
    },
    {
      championId: 5,
      games: 4,
      wins: 2,
      losses: 2,
      winrate: 50,
      lastPlayedAt: '2026-11-23T18:04:00.000Z',
    },
    {
      championId: 90,
      games: 1,
      wins: 1,
      losses: 0,
      winrate: 100,
      lastPlayedAt: '2026-11-22T18:04:00.000Z',
    },
  ],
  ...overrides,
})

const game = (overrides: Partial<MatchGameDto> = {}): MatchGameDto => ({
  matchId: 'g1',
  gameStartAt: '2026-11-25T18:04:00.000Z',
  kind: 'flex',
  provenance: 'riot',
  isRemake: false,
  queueId: 440,
  durationSeconds: 2100,
  teamCount: 5,
  player: { userId: 'u1', displayName: 'Lena', account: 'Lena#EUW' },
  championId: 103,
  role: 'TOP',
  win: true,
  kills: 1,
  deaths: 4,
  assists: 22,
  cs: 201,
  goldEarned: 9000,
  visionScore: 20,
  lane: {
    partner: null,
    laneOpponent: { puuid: 'enemy', userId: null, displayName: null, championId: 24 },
    opponentPartner: null,
  },
  note: 'scrim note',
  ...overrides,
})

const SNAPSHOT: ChampionsDto = {
  patch: '16.23.1',
  previousPatch: '16.22.1',
  patchPublishedAt: 1_795_113_623_358,
  fetchedAt: 1_795_113_900_000,
  state: 'current',
  champions: [],
}

beforeEach(() => {
  resetApiState()
  apiState.champions = { data: SNAPSHOT, error: null, status: 200 }
})

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/t/alpha/stats']}>
          <Routes>
            <Route path="/t/:slug/stats" element={<StatsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

describe('StatsPage header', () => {
  test('shows the patch chip beside the page title', async () => {
    renderPage()

    const title = await screen.findByRole('heading', { name: 'Stats' })
    expect(title.tagName).toBe('H1')
    const chip = await screen.findByText(/^Patch 16\.23\.1/)
    expect(chip.getAttribute('data-shape')).toBe('chip')

    // the chip sits in the same header group as the title, not off in a corner
    const headerGroup = title.parentElement
    expect(headerGroup?.contains(chip)).toBe(true)
  })

  test('secondary actions live behind one overflow menu, not as competing buttons', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Stats' })

    // neither action is a visible standalone button in the header band
    expect(screen.queryByRole('button', { name: 'Refresh now' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Codes' })).toBeNull()

    // the menu carries both; Mantine renders the dropdown only after a click and happy-dom
    // never transitions it to "entered", hence `hidden: true`
    const trigger = await screen.findByRole('button', { name: /actions/i })
    fireEvent.click(trigger)
    const refresh = await screen.findByRole('menuitem', { name: /Refresh now/, hidden: true })
    const codes = await screen.findByRole('menuitem', { name: /Tournament codes/, hidden: true })
    expect(refresh).toBeTruthy()
    expect(codes).toBeTruthy()
  })

  test('choosing Tournament codes closes the menu but keeps the dialog open', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Stats' })

    fireEvent.click(await screen.findByRole('button', { name: /actions/i }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /Tournament codes/, hidden: true }))

    // the dialog survives the menu closing - it must not be tied to the dropdown's lifetime, and no
    // hidden menu/dropdown ancestor may take it off screen with it
    const dialog = await screen.findByRole('dialog', { name: 'Tournament codes' })
    await waitFor(() => {
      expect(dialog.closest('[aria-hidden="true"]')).toBeNull()
    })
    expect(dialog.isConnected).toBe(true)
  })
})

describe('StatsPage player table', () => {
  const players = [
    player(),
    player({
      userId: 'u2',
      displayName: 'Marco',
      role: 'JGL',
      games: 29,
      wins: 17,
      losses: 12,
      winrate: 58,
      champions: [
        {
          championId: 64,
          games: 8,
          wins: 5,
          losses: 3,
          winrate: 62,
          lastPlayedAt: '2026-11-25T18:04:00.000Z',
        },
        {
          championId: 62,
          games: 3,
          wins: 1,
          losses: 2,
          winrate: 33,
          lastPlayedAt: '2026-11-24T18:04:00.000Z',
        },
      ],
    }),
  ]

  beforeEach(() => {
    apiState.statsList = { data: { players }, error: null, status: 200 }
    apiState.matchGames = {
      data: { games: [game()], nextCursor: null, scope: 'all' },
      error: null,
      status: 200,
    }
  })

  test('shows one row per player with role, winrate, games and record', async () => {
    renderPage()
    const row = await screen.findByTestId('player-row-u1')
    expect(row.textContent).toContain('Lena')
    expect(row.textContent).toContain('Top')
    expect(row.textContent).toContain('61%')
    expect(row.textContent).toContain('34')
    expect(row.textContent).toContain('21 / 13')
    expect(screen.getByTestId('player-row-u2').textContent).toContain('Marco')
  })

  test('collapsed row lists the top three champions and counts the rest', async () => {
    renderPage()
    const row = await screen.findByTestId('player-row-u1')
    expect(row.textContent).toContain('Champion #103')
    expect(row.textContent).toContain('Champion #2')
    expect(row.textContent).toContain('Champion #5')
    // the fourth champion is only in the expanded champion table
    expect(row.textContent).not.toContain('Champion #90')
    expect(row.textContent).toContain('+1')
  })

  test('clicking a row expands its champion table, one row at a time', async () => {
    renderPage()
    const row = await screen.findByTestId('player-row-u1')
    expect(screen.queryByTestId('player-detail-u1')).toBeNull()

    fireEvent.click(row)
    const detail = await screen.findByTestId('player-detail-u1')
    expect(detail.textContent).toContain('Champion #90')

    // opening another row closes the first (after its slide-up finishes)
    fireEvent.click(screen.getByTestId('player-row-u2'))
    await screen.findByTestId('player-detail-u2')
    await waitFor(() => expect(screen.queryByTestId('player-detail-u1')).toBeNull())

    // clicking the open row again collapses it
    fireEvent.click(screen.getByTestId('player-row-u2'))
    await waitFor(() => expect(screen.queryByTestId('player-detail-u2')).toBeNull())
  })

  test("prefetches every player's first log page so expanding is instant", async () => {
    renderPage()
    await screen.findByTestId('player-row-u1')
    await waitFor(() => expect(apiState.calls.gamesGet).toBe(2))

    fireEvent.click(screen.getByTestId('player-row-u1'))
    await screen.findByTestId('player-detail-u1')
    expect(apiState.calls.gamesGet).toBe(2)
  })

  test("expanding a row reveals that player's game log and Enter a game", async () => {
    renderPage()
    const row = await screen.findByTestId('player-row-u1')
    expect(screen.queryByRole('button', { name: /Enter a game/ })).toBeNull()

    fireEvent.click(row)
    const detail = await screen.findByTestId('player-detail-u1')
    expect(await screen.findByText('scrim note')).toBeDefined()
    expect(detail.textContent).toContain('25.11.2026')
    expect(screen.getByRole('button', { name: /Enter a game/ })).toBeDefined()
  })

  test('Enter a game in the expansion opens the manual match form', async () => {
    renderPage()
    fireEvent.click(await screen.findByTestId('player-row-u1'))
    fireEvent.click(await screen.findByRole('button', { name: /Enter a game/ }))
    expect(await screen.findByRole('dialog', { name: 'Enter a game' })).toBeDefined()
  })

  test('Load more appears only when another page exists', async () => {
    renderPage()
    fireEvent.click(await screen.findByTestId('player-row-u1'))
    await screen.findByTestId('player-detail-u1')
    expect(screen.queryByRole('button', { name: /Load more/ })).toBeNull()

    cleanup()
    apiState.matchGames = {
      data: { games: [game()], nextCursor: 'c2', scope: 'all' },
      error: null,
      status: 200,
    }
    renderPage()
    fireEvent.click(await screen.findByTestId('player-row-u1'))
    expect(await screen.findByRole('button', { name: /Load more/ })).toBeDefined()
  })

  test('Show less collapses loaded game-log pages back to the first page', async () => {
    apiState.matchGamesByCursor = {
      '': {
        data: { games: [game()], nextCursor: 'c2', scope: 'all' },
        error: null,
        status: 200,
      },
      c2: {
        data: {
          games: [game({ matchId: 'g2', note: 'second page note' })],
          nextCursor: null,
          scope: 'all',
        },
        error: null,
        status: 200,
      },
    }
    renderPage()
    fireEvent.click(await screen.findByTestId('player-row-u1'))
    await screen.findByTestId('player-detail-u1')
    expect(screen.queryByRole('button', { name: 'Show less' })).toBeNull()

    fireEvent.click(await screen.findByRole('button', { name: /Load more/ }))
    expect(await screen.findByText('second page note')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))

    expect(screen.queryByText('second page note')).toBeNull()
    expect(screen.getByText('scrim note')).toBeDefined()
    expect(screen.getByRole('button', { name: /Load more/ })).toBeDefined()
  })

  test('expanding slides open from above and closing goes back up', async () => {
    renderPage()
    fireEvent.click(await screen.findByTestId('player-row-u1'))
    const detail = await screen.findByTestId('player-detail-u1')
    expect(detail.getAttribute('data-state')).toBe('open')

    // closing keeps the row mounted for the slide-up, marked as closing
    fireEvent.click(screen.getByTestId('player-row-u1'))
    await waitFor(() =>
      expect(screen.getByTestId('player-detail-u1').getAttribute('data-state')).toBe('closing'),
    )
    await waitFor(() => expect(screen.queryByTestId('player-detail-u1')).toBeNull())
  })

  test('the metric strip sums the players into four cards', async () => {
    renderPage()
    const strip = await screen.findByTestId('metric-strip')
    expect(strip.textContent).toContain('Games')
    expect(strip.textContent).toContain('63')
    expect(strip.textContent).toContain('Winrate')
    expect(strip.textContent).toContain('60%')
    expect(strip.textContent).toContain('W / L')
    expect(strip.textContent).toContain('38 / 25')
    expect(strip.textContent).toContain('Last played')
    expect(strip.textContent).toContain('25.11.2026')
  })
})
