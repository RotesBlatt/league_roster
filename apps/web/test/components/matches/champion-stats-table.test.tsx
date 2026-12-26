import { beforeEach, describe, expect, test } from 'bun:test'
import type { ChampionStatDto, ChampionsDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { apiState, installApiMock, resetApiState } from '../../api-mock.ts'

/**
 * The champion table inside a player's expanded stats row (ui-rework.md §11.6 slice 8): only the
 * first 15 champions are listed; the rest arrive in a second batch on click.
 */
installApiMock()

const { ChampionStatsTable } = await import(
  '../../../src/components/matches/ChampionStatsTable.tsx'
)

const SNAPSHOT: ChampionsDto = {
  patch: '16.23.1',
  previousPatch: '16.22.1',
  patchPublishedAt: 1_795_113_623_358,
  fetchedAt: 1_795_113_900_000,
  state: 'current',
  champions: [],
}

const champion = (index: number): ChampionStatDto => ({
  championId: 1000 + index,
  games: 30 - index,
  wins: 15,
  losses: 15,
  winrate: 50,
  lastPlayedAt: '2026-11-25T18:04:00.000Z',
})

function ui(champions: ChampionStatDto[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <ChampionStatsTable champions={champions} />
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  apiState.champions = { data: SNAPSHOT, error: null, status: 200 }
})

describe('ChampionStatsTable', () => {
  test('shows the first 15 champions and hides the rest behind a show-more button', () => {
    ui(Array.from({ length: 20 }, (_, index) => champion(index)))

    expect(screen.getByText('Champion #1000')).toBeDefined()
    expect(screen.getByText('Champion #1014')).toBeDefined()
    expect(screen.queryByText('Champion #1015')).toBeNull()
    expect(screen.getByRole('button', { name: /Show more/ }).textContent).toContain('5')
  })

  test('clicking show more reveals the remaining champions and drops the button', () => {
    ui(Array.from({ length: 20 }, (_, index) => champion(index)))

    fireEvent.click(screen.getByRole('button', { name: /Show more/ }))

    expect(screen.getByText('Champion #1019')).toBeDefined()
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
  })

  test('show less collapses the list back to the first batch', () => {
    ui(Array.from({ length: 20 }, (_, index) => champion(index)))

    fireEvent.click(screen.getByRole('button', { name: /Show more/ }))
    expect(screen.getByText('Champion #1019')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))

    expect(screen.getByText('Champion #1014')).toBeDefined()
    expect(screen.queryByText('Champion #1015')).toBeNull()
    expect(screen.getByRole('button', { name: /Show more/ }).textContent).toContain('5')
  })

  test('no button when 15 or fewer champions', () => {
    ui(Array.from({ length: 15 }, (_, index) => champion(index)))

    expect(screen.getByText('Champion #1014')).toBeDefined()
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
  })

  test('the table scrolls inside its own container on a narrow card', () => {
    ui([champion(0)])

    const table = screen.getByRole('table')
    expect(table.closest('.mantine-TableScrollContainer-scrollContainer')).not.toBeNull()
  })

  test('winrate tones use palette tokens, not Mantine colours', () => {
    ui([
      { ...champion(0), games: 10, wins: 7, losses: 3, winrate: 70 },
      { ...champion(1), games: 10, wins: 5, losses: 5, winrate: 50 },
      { ...champion(2), games: 10, wins: 2, losses: 8, winrate: 20 },
      { ...champion(3), games: 0, wins: 0, losses: 0, winrate: null },
    ])

    expect(screen.getByText('70%').style.color).toBe('var(--success)')
    expect(screen.getByText('50%').style.color).toBe('var(--gold)')
    expect(screen.getByText('20%').style.color).toBe('var(--danger-strong)')
    expect(screen.getByText('–').style.color).toBe('var(--text-muted)')
  })
})
