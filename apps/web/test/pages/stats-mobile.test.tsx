import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import type { ChampionsDto, PlayerStatsDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * Below `md` the stats table is not rendered — compact player cards replace it, and tapping a
 * card expands its champion table (ui-rework.md §11.6 slice 8, backlog decisions 2026-12-20).
 */

installApiMock()

const realMatchMedia = window.matchMedia
window.matchMedia = ((query: string) => ({
  matches: true,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia

const { StatsPage } = await import('../../src/pages/StatsPage.tsx')

afterAll(() => {
  window.matchMedia = realMatchMedia
})

const SNAPSHOT: ChampionsDto = {
  patch: '16.23.1',
  previousPatch: '16.22.1',
  patchPublishedAt: 1_795_113_623_358,
  fetchedAt: 1_795_113_900_000,
  state: 'current',
  champions: [],
}

const players: PlayerStatsDto[] = [
  {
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
        championId: 90,
        games: 1,
        wins: 1,
        losses: 0,
        winrate: 100,
        lastPlayedAt: '2026-11-22T18:04:00.000Z',
      },
    ],
  },
]

beforeEach(() => {
  resetApiState()
  apiState.champions = { data: SNAPSHOT, error: null, status: 200 }
  apiState.statsList = { data: { players }, error: null, status: 200 }
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/t/alpha/stats']}>
          <Routes>
            <Route path="/t/:slug/stats" element={<StatsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

describe('StatsPage on mobile', () => {
  test('the table is not rendered — compact cards replace it', async () => {
    renderPage()

    const card = await screen.findByTestId('player-card-u1')
    expect(card.textContent).toContain('Lena')
    expect(screen.queryByRole('table')).toBeNull()
  })

  test('the card carries role, winrate, figures and top champions', async () => {
    renderPage()
    const card = await screen.findByTestId('player-card-u1')
    expect(card.textContent).toContain('Top')
    expect(card.textContent).toContain('61%')
    expect(card.textContent).toContain('34')
    expect(card.textContent).toContain('21')
    expect(card.textContent).toContain('Champion #103')
    expect(card.textContent).toContain('Champion #90')
  })

  test('tapping the card expands its champion table', async () => {
    renderPage()
    await screen.findByTestId('player-card-u1')
    fireEvent.click(screen.getByRole('button', { name: /Lena/ }))
    const detail = await screen.findByTestId('player-detail-u1')
    expect(detail.textContent).toContain('Champion #90')
  })
})
