import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import type { Me, RosterEntryDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * ui-rework.md §5.1: below the `md` breakpoint the roster table is not rendered — a list replaces
 * it. One primary line (role, name, ranks, state); the secondary facts and the captain's actions
 * live in the row's Menu. happy-dom has no layout, so the test stubs `matchMedia` to report
 * mobile; the visual check at 360/390 px is the human checklist.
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

const { RosterPage } = await import('../../src/pages/RosterPage.tsx')

afterAll(() => {
  window.matchMedia = realMatchMedia
})

const me = (role: Me['role'] = 'captain'): Me => ({
  id: 'u1',
  name: 'Captain',
  email: 'c@test.local',
  image: null,
  teamId: 't1',
  teamSlug: 'alpha',
  role,
  status: 'active',
})

const rows: RosterEntryDto[] = [
  {
    id: 'e1',
    userId: 'u1',
    displayName: 'Jules',
    role: 'MID',
    note: 'shotcaller',
    isActive: true,
    account: {
      id: 'acc-1',
      gameName: 'Hide on bush',
      tagLine: 'EUW',
      verifiedAt: 1,
      isMain: true,
      unreadable: false,
      ranks: { solo: { tier: 'GOLD', division: 'II', lp: 0 }, flex: null, ranked5: null },
    },
  },
  {
    id: 'e2',
    userId: 'u2',
    displayName: 'No Profile',
    role: null,
    note: null,
    isActive: false,
    account: null,
  },
]

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // happy-dom gives every element a zero rect, so floating-ui marks the menu's reference as
  // "hidden" and Mantine hides the dropdown; `env="test"` is Mantine's escape hatch for exactly
  // this — transitions render immediately and referenceHidden stays false.
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/t/alpha/roster']}>
          <Routes>
            <Route path="/t/:slug/roster" element={<RosterPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me(), error: null, status: 200 }
  apiState.rosterList = { data: rows, error: null, status: 200 }
  apiState.memberList = { data: [], error: null, status: 200 }
})

describe('RosterPage on mobile', () => {
  test('the table is not rendered — the list replaces it', async () => {
    renderPage()

    expect(await screen.findByText('Jules')).toBeDefined()
    expect(screen.queryByRole('table')).toBeNull()
  })

  test('the primary line carries role, name and ranks; state rides along', async () => {
    renderPage()

    expect(await screen.findByText('Jules')).toBeDefined()
    expect(screen.getByText('Mid')).toBeDefined()
    expect(screen.getByText('Solo Gold II')).toBeDefined()
    // the inactive row says so without opening anything
    expect(screen.getByText('No Profile')).toBeDefined()
    expect(screen.getAllByText('inactive').length).toBeGreaterThan(0)
  })

  test('the inspector is desktop-only — the list replaces the whole grid', async () => {
    renderPage()

    expect(await screen.findByText('Jules')).toBeDefined()
    expect(screen.queryByRole('region', { name: 'Selected player' })).toBeNull()
  })

  test('the row menu carries the secondary facts and the captain actions', async () => {
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Jules row actions/ }))

    expect(await screen.findByText('Hide on bush#EUW')).toBeDefined()
    expect(screen.getByText('shotcaller')).toBeDefined()
    // the row is the context: the items need no name of their own
    expect(await screen.findByRole('menuitem', { name: /^Edit$/ })).toBeDefined()
    expect(screen.getByRole('menuitem', { name: /Remove from roster/ })).toBeDefined()
  })

  test('edit from the row menu opens the same entry modal', async () => {
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Jules row actions/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Edit$/ }))

    expect(await screen.findByText('Edit roster entry')).toBeDefined()
  })

  test('a member sees the facts but no write actions in the menu', async () => {
    apiState.me = { data: me('member'), error: null, status: 200 }
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Jules row actions/ }))

    expect(await screen.findByText('Hide on bush#EUW')).toBeDefined()
    expect(screen.queryByRole('menuitem', { name: /^Edit$/ })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /Remove from roster/ })).toBeNull()
  })
})
