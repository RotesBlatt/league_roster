import { beforeEach, describe, expect, test } from 'bun:test'
import type { ChampionsDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * `PatchStatus` moved out of the app header and onto the Stats page header (ui-rework.md slice 4c):
 * that page is where champion labels actually appear, so the patch fact belongs beside its title.
 */
installApiMock()

const { StatsPage } = await import('../../src/pages/StatsPage.tsx')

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
