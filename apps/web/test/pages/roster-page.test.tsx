import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me, RosterEntryDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The roster page renders the **join**: the captain's entry (note, active, override) plus what the
 * player owns (name, main account). Nothing on this page can rename a player — that is the point
 * of the split, and the page must not offer a field the API would refuse.
 */
installApiMock()

const { RosterPage } = await import('../../src/pages/RosterPage.tsx')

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
      verifiedAt: null,
      isMain: true,
      unreadable: false,
      ranks: { solo: null, flex: null },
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
  return render(
    <MantineProvider>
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

const jules = {
  id: 'u1',
  name: 'Jules',
  email: 'j@test.local',
  image: null,
  role: 'member' as const,
  status: 'active' as const,
  createdAt: 0,
  hasRosterEntry: true,
  teamId: 't1',
  accounts: [{ id: 'acc-1', gameName: 'Hide on bush', tagLine: 'EUW', isMain: true }],
}

describe('RosterPage', () => {
  test('renders what the player owns and what the captain owns, in one row', async () => {
    renderPage()

    // the inspector repeats the selected row's facts, so table facts are scoped to the table
    const table = await screen.findByRole('table')
    expect(within(table).getByText('Jules')).toBeDefined()
    // the main account, with its honest state: typed in, never checked against Riot
    expect(within(table).getByText('Hide on bush#EUW')).toBeDefined()
    expect(within(table).getByText('unverified')).toBeDefined()
    // the captain's note, and a member with no stated position
    expect(within(table).getByText('shotcaller')).toBeDefined()
    expect(within(table).getByText('unassigned')).toBeDefined()
  })

  test('a captain gets the member picker, not a free-text form', async () => {
    renderPage()

    expect(await screen.findByRole('button', { name: /Add from team/i })).toBeDefined()
    // the old form's fields are gone: a captain cannot type a name or a Riot ID here
    expect(screen.queryByPlaceholderText('Hide on bush')).toBeNull()
  })

  test('removing asks first, and sends nothing until you confirm', async () => {
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Row actions for Jules' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }))

    // the dialog names the player and promises the profile stays untouched
    expect(await screen.findByText(/will be removed from this team/)).toBeDefined()
    expect(apiState.sentRosterPatch).toBeUndefined()

    fireEvent.click(screen.getByRole('button', { name: 'Remove from roster' }))

    await waitFor(() => expect(apiState.sentRosterPatch).toEqual({ id: 'e1' }))
  })

  test('the pencil opens the entry, and saving sends the account chosen for this team', async () => {
    apiState.memberList = { data: [jules], error: null, status: 200 }
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Row actions for Jules' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    expect(await screen.findByText('Edit roster entry')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(apiState.sentRosterPatch).toMatchObject({
        id: 'e1',
        body: { accountId: 'acc-1', note: 'shotcaller', roleOverride: 'MID', isActive: true },
      }),
    )
  })

  test('the table breathes in the page column instead of forcing a horizontal scroll', async () => {
    const { container } = renderPage()

    expect(await screen.findByRole('table')).toBeDefined()
    // the old minWidth={820} ScrollContainer made the table scroll sideways before the page did
    expect(container.querySelector('[style*="--table-min-width"]')).toBeNull()
  })

  test('a row click selects the row, and the first row starts selected', async () => {
    const { container } = renderPage()
    const table = await screen.findByRole('table')
    const selectedRows = () => container.querySelectorAll("tr[data-selected='true']")

    expect(selectedRows()).toHaveLength(1)
    expect(selectedRows()[0]?.textContent).toContain('Jules')

    fireEvent.click(within(table).getByText('No Profile'))
    expect(selectedRows()).toHaveLength(1)
    expect(selectedRows()[0]?.textContent).toContain('No Profile')
  })

  test('toggling the active switch does not change the selection', async () => {
    const { container } = renderPage()
    const table = await screen.findByRole('table')
    fireEvent.click(within(table).getByText('No Profile'))

    fireEvent.click(screen.getByLabelText('Jules active'))

    const selected = container.querySelectorAll("tr[data-selected='true']")
    expect(selected).toHaveLength(1)
    expect(selected[0]?.textContent).toContain('No Profile')
  })

  test('one overflow menu per row carries the captains row actions', async () => {
    renderPage()

    const triggers = await screen.findAllByRole('button', { name: /Row actions for/ })
    expect(triggers).toHaveLength(2)

    fireEvent.click(triggers[0]!)
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual(['Edit', 'Remove'])
  })

  test('the inspector shows the selected player and follows the row click', async () => {
    renderPage()
    const inspector = await screen.findByRole('region', { name: 'Selected player' })
    const table = await screen.findByRole('table')

    // the first row starts selected: Jules, his note, and his unranked queues said plainly
    expect(within(inspector).getByText('Jules')).toBeDefined()
    expect(within(inspector).getByText('shotcaller')).toBeDefined()
    expect(within(inspector).getAllByText('Unranked')).toHaveLength(2)

    fireEvent.click(within(table).getByText('No Profile'))
    expect(within(inspector).getByText('No Profile')).toBeDefined()
    // the meta line reads as one string: role · account
    expect(within(inspector).getByText('Unassigned · no account')).toBeDefined()
    expect(within(inspector).getByText('no account on this team')).toBeDefined()
  })

  test('a plain member sees the roster but no write controls', async () => {
    apiState.me = { data: me('member'), error: null, status: 200 }
    renderPage()

    expect(await screen.findByRole('table')).toBeDefined()
    expect(screen.queryByRole('button', { name: /Add from team/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Row actions/ })).toBeNull()
  })
})

describe('ranks on the roster', () => {
  test('a row shows the ranks of the account this team uses, queue included', async () => {
    const ranked: RosterEntryDto = {
      id: 'e1',
      userId: 'u1',
      displayName: 'Jules',
      role: 'MID',
      note: null,
      isActive: true,
      account: {
        id: 'acc-1',
        gameName: 'Hide on bush',
        tagLine: 'EUW',
        verifiedAt: 1,
        isMain: true,
        unreadable: false,
        ranks: {
          solo: { tier: 'GOLD', division: 'II' },
          flex: { tier: 'SILVER', division: 'IV' },
        },
      },
    }

    apiState.rosterList = { data: [ranked], error: null, status: 200 }
    renderPage()

    const table = await screen.findByRole('table')
    expect(within(table).getByText('Solo Gold II')).toBeTruthy()
    expect(within(table).getByText('Flex Silver IV')).toBeTruthy()
  })

  test('an account without ranks shows none — the badge row stays empty', async () => {
    renderPage()

    // rows[0] is unverified and unranked: the label is there, no rank badge is invented
    expect(await screen.findByText('Hide on bush#EUW')).toBeTruthy()
    // scoped to the table: the inspector's "Solo Q"/"Flex" row labels are static furniture
    const table = await screen.findByRole('table')
    expect(within(table).queryByText(/Solo |Flex /)).toBeNull()
  })
})
