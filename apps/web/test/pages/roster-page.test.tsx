import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me, RosterEntryDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { getLocale, overwriteGetLocale } from '@paraglide/runtime.js'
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
      ranks: { solo: null, flex: null, ranked5: null },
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

  test('a focused row selects with Enter or Space, but controls inside it keep their keys', async () => {
    const { container } = renderPage()
    const table = await screen.findByRole('table')
    const selectedRows = () => container.querySelectorAll("tr[data-selected='true']")
    const rowFor = (name: string) =>
      within(table).getByText(name).closest<HTMLTableRowElement>('tr')!

    const noProfile = rowFor('No Profile')
    expect(noProfile.tabIndex).toBe(0)
    noProfile.focus()
    fireEvent.keyDown(noProfile, { key: 'Enter' })
    expect(selectedRows()[0]?.textContent).toContain('No Profile')

    const jules = rowFor('Jules')
    jules.focus()
    fireEvent.keyDown(jules, { key: ' ' })
    expect(selectedRows()[0]?.textContent).toContain('Jules')

    // pressing a key on the row's menu trigger must not also select that row
    fireEvent.click(within(table).getByText('No Profile'))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Row actions for Jules' }), {
      key: 'Enter',
    })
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

    // the first row starts selected: Jules, his note, and one plain fallback for both empty queues
    expect(within(inspector).getByText('Jules')).toBeDefined()
    expect(within(inspector).getByText('shotcaller')).toBeDefined()
    expect(within(inspector).getAllByText('Unranked')).toHaveLength(1)

    fireEvent.click(within(table).getByText('No Profile'))
    expect(within(inspector).getByText('No Profile')).toBeDefined()
    // the meta line reads as one string: role · account
    expect(within(inspector).getByText('Unassigned · no account')).toBeDefined()
    expect(within(inspector).getByText('no account on this team')).toBeDefined()
    // no account: the ranks fallback is "—", alongside the note's own "—"
    expect(within(inspector).getAllByText('—')).toHaveLength(2)
  })

  test('the inspector rank lines pair the queue label with the tier only, never twice', async () => {
    const ranked: RosterEntryDto = {
      ...rows[0]!,
      account: {
        ...rows[0]!.account!,
        ranks: {
          solo: { tier: 'PLATINUM', division: 'III', lp: 45 },
          flex: { tier: 'DIAMOND', division: 'IV', lp: 12 },
          ranked5: { tier: 'MASTER', division: null, lp: 120 },
        },
      },
    }
    apiState.rosterList = { data: [ranked], error: null, status: 200 }
    renderPage()

    const inspector = await screen.findByRole('region', { name: 'Selected player' })
    // three columns, one per queue: the column says the queue, the mono value says the tier
    expect(within(inspector).getByText('Solo')).toBeDefined()
    expect(within(inspector).getByText('Flex')).toBeDefined()
    expect(within(inspector).getByText('5v5')).toBeDefined()
    expect(within(inspector).getByText('Platinum III')).toBeDefined()
    expect(within(inspector).getByText('Diamond IV')).toBeDefined()
    expect(within(inspector).getByText('Master')).toBeDefined()
    expect(within(inspector).getByText('45 LP')).toBeDefined()
    expect(within(inspector).getByText('12 LP')).toBeDefined()
    expect(within(inspector).getByText('120 LP')).toBeDefined()
    expect(within(inspector).queryByText('Solo Platinum III')).toBeNull()
    expect(within(inspector).queryByText('Flex Diamond IV')).toBeNull()
  })

  test('one ranked queue leaves the other column saying it has no rank', async () => {
    const halfRanked: RosterEntryDto = {
      ...rows[0]!,
      account: {
        ...rows[0]!.account!,
        ranks: { solo: { tier: 'PLATINUM', division: 'III', lp: 45 }, flex: null, ranked5: null },
      },
    }
    apiState.rosterList = { data: [halfRanked], error: null, status: 200 }
    renderPage()

    const inspector = await screen.findByRole('region', { name: 'Selected player' })
    expect(within(inspector).getByText('Platinum III')).toBeDefined()
    expect(within(inspector).getByText('45 LP')).toBeDefined()
    expect(within(inspector).getAllByText('no rank in this queue')).toHaveLength(2)
  })

  test('the header carries the status pill and one primary CTA, and no crumb', async () => {
    apiState.teamList = {
      data: [{ id: 't1', slug: 'alpha', name: 'Alpha', shortName: null, role: 'captain' }],
      error: null,
      status: 200,
    }
    renderPage()

    expect(await screen.findByText('1 active · 1 inactive')).toBeDefined()
    expect(screen.getByText('1 active · 1 inactive').getAttribute('data-tone')).toBe('success')
    // the header is the title and its actions — nothing sits above the title
    expect(screen.queryByText('Team Alpha / Roster')).toBeNull()
    expect(
      screen.getByRole('button', { name: /Add from team/i }).getAttribute('data-variant'),
    ).toBe('primary')
  })

  test('a plain member sees the roster but no write controls', async () => {
    apiState.me = { data: me('member'), error: null, status: 200 }
    renderPage()

    expect(await screen.findByRole('table')).toBeDefined()
    expect(screen.queryByRole('button', { name: /Add from team/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Row actions/ })).toBeNull()
  })
})

describe('RosterPage in the de locale', () => {
  const originalGetLocale = getLocale

  test('the read view speaks German: header, table, inspector and row menu', async () => {
    overwriteGetLocale(() => 'de')
    try {
      renderPage()

      expect(await screen.findByRole('heading', { name: 'Kader' })).toBeDefined()
      const table = await screen.findByRole('table')
      for (const header of ['Spieler', 'Rolle', 'Account', 'Notiz', 'Aktiv']) {
        expect(within(table).getByText(header)).toBeDefined()
      }

      // the inspector follows the row click, meta line and all
      const inspector = await screen.findByRole('region', { name: 'Ausgewählter Spieler' })
      fireEvent.click(within(table).getByText('No Profile'))
      expect(within(inspector).getByText('Nicht zugewiesen · Kein Account')).toBeDefined()

      // the captain's row menu translates its items
      fireEvent.click(screen.getByRole('button', { name: 'Zeilenaktionen für Jules' }))
      const items = await screen.findAllByRole('menuitem')
      expect(items.map((item) => item.textContent)).toEqual(['Bearbeiten', 'Entfernen'])
    } finally {
      overwriteGetLocale(originalGetLocale)
    }
  })

  test('the member view says ja and nein in German', async () => {
    apiState.me = { data: me('member'), error: null, status: 200 }
    overwriteGetLocale(() => 'de')
    try {
      renderPage()

      const table = await screen.findByRole('table')
      expect(within(table).getByText('ja')).toBeDefined()
      expect(within(table).getByText('nein')).toBeDefined()
    } finally {
      overwriteGetLocale(originalGetLocale)
    }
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
          solo: { tier: 'GOLD', division: 'II', lp: 0 },
          flex: { tier: 'SILVER', division: 'IV', lp: 0 },
          ranked5: { tier: 'PLATINUM', division: 'IV', lp: 96 },
        },
      },
    }

    apiState.rosterList = { data: [ranked], error: null, status: 200 }
    renderPage()

    const table = await screen.findByRole('table')
    expect(within(table).getByText('Solo Gold II')).toBeTruthy()
    expect(within(table).getByText('Flex Silver IV')).toBeTruthy()
    expect(within(table).getByText('5v5 Platinum IV')).toBeTruthy()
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
