import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import type { InviteDto, Me, MemberDto, TeamSummary } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * ui-rework.md §5.1/§9.1: below the `md` breakpoint the admin tables are not rendered — lists
 * replace them. The invite form stays: it is a form, not a table. Same harness as
 * roster-mobile.test.tsx — `matchMedia` stubs mobile, `env="test"` keeps Mantine's dropdowns
 * visible in happy-dom (zero rects would otherwise hide them).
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

const { AdminPage } = await import('../../src/pages/AdminPage.tsx')

afterAll(() => {
  window.matchMedia = realMatchMedia
})

const alpha: TeamSummary = {
  id: 'id-alpha',
  slug: 'alpha',
  name: 'Alpha',
  shortName: 'AL',
  role: 'captain',
}

const me: Me = {
  id: 'u1',
  name: 'Julius',
  email: 'j@test.local',
  image: null,
  teamId: alpha.id,
  teamSlug: 'alpha',
  role: 'captain',
  status: 'active',
}

const members: MemberDto[] = [
  // the captain himself: his own row must offer no way to disable him
  {
    id: 'u1',
    name: 'Julius',
    email: 'j@test.local',
    image: null,
    role: 'member',
    status: 'active',
    createdAt: 0,
    hasRosterEntry: false,
    accounts: [],
    teamId: alpha.id,
  },
  {
    id: 'm1',
    name: 'Cap',
    email: 'cap@example.test',
    image: null,
    role: 'captain',
    status: 'active',
    createdAt: 0,
    hasRosterEntry: false,
    accounts: [],
    teamId: alpha.id,
  },
  {
    id: 'm2',
    name: 'Old',
    email: 'old@example.test',
    image: null,
    role: 'member',
    status: 'disabled',
    createdAt: 0,
    hasRosterEntry: false,
    accounts: [],
    teamId: alpha.id,
  },
]

const invites: InviteDto[] = [
  {
    id: 'i1',
    code: 'a',
    note: 'for Julius',
    maxUses: 1,
    uses: 0,
    expiresAt: null,
    revokedAt: null,
    createdAt: 0,
    createdByName: null,
    path: '/join/a',
  },
  {
    id: 'i2',
    code: 'b',
    note: null,
    maxUses: 2,
    uses: 1,
    expiresAt: 1,
    revokedAt: null,
    createdAt: 0,
    createdByName: null,
    path: '/join/b',
  },
  {
    id: 'i3',
    code: 'c',
    note: null,
    maxUses: 3,
    uses: 2,
    expiresAt: null,
    revokedAt: 1,
    createdAt: 0,
    createdByName: null,
    path: '/join/c',
  },
]

function renderAdmin() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/t/alpha/admin']}>
          <Routes>
            <Route path="/t/:slug/admin" element={<AdminPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
  apiState.teamList = { data: [alpha], error: null, status: 200 }
  apiState.memberList = { data: members, error: null, status: 200 }
  apiState.inviteList = { data: invites, error: null, status: 200 }
})

describe('AdminPage on mobile', () => {
  // every test asserts the table is gone *after* the data has landed — before that, a desktop
  // render has not painted its table yet and the assertion would pass trivially
  test('the tables are not rendered — the invite form stays', async () => {
    const { container } = renderAdmin()

    expect(await screen.findByText('for Julius')).toBeDefined()
    expect(screen.queryByRole('table')).toBeNull()
    expect(container.querySelector('[class*="mantine-Paper"]')).toBeNull()
    // the create form is a form, not a table: it survives the mobile shape
    expect(screen.getByRole('button', { name: /Create/ })).toBeDefined()
  })

  test('an invite row leads with state, note and uses', async () => {
    renderAdmin()

    expect(await screen.findByText('for Julius')).toBeDefined()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('0/1')).toBeDefined()
    expect(screen.getByText('1/2')).toBeDefined()
    expect(screen.getByText('2/3')).toBeDefined()
    // the three settled states, each a chip
    expect(screen.getByText('active')).toBeDefined()
    expect(screen.getByText('expired')).toBeDefined()
    expect(screen.getByText('revoked')).toBeDefined()
  })

  test('the invite menu carries the link, copy and revoke', async () => {
    renderAdmin()

    fireEvent.click(await screen.findByRole('button', { name: 'Actions for /join/a' }))
    expect(screen.queryByRole('table')).toBeNull()

    // the link itself lives in the menu — the row leads with the note, not the path
    expect(await screen.findByText('/join/a')).toBeDefined()
    expect(screen.getByRole('menuitem', { name: /Copy link/ })).toBeDefined()
    expect(screen.getByRole('menuitem', { name: 'Revoke' })).toBeDefined()
  })

  test('an expired or revoked invite offers no revoke', async () => {
    renderAdmin()

    fireEvent.click(await screen.findByRole('button', { name: 'Actions for /join/b' }))
    expect(screen.queryByRole('table')).toBeNull()
    expect(await screen.findByRole('menuitem', { name: /Copy link/ })).toBeDefined()
    expect(screen.queryByRole('menuitem', { name: 'Revoke' })).toBeNull()
  })

  test('a member row leads with name, role and state', async () => {
    renderAdmin()

    expect(await screen.findByText('Cap')).toBeDefined()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('captain')).toBeDefined()
    // two members wear the plain role tag; the captain wears the gold marker
    expect(screen.getAllByText('member').length).toBe(2)
    // the disabled state rides along without opening anything
    expect(screen.getByText('disabled')).toBeDefined()
  })

  test('the member menu carries the secondary facts and the actions', async () => {
    renderAdmin()

    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Old' }))
    expect(screen.queryByRole('table')).toBeNull()

    expect(await screen.findByText('old@example.test')).toBeDefined()
    expect(screen.getByRole('menuitem', { name: 'Re-enable' })).toBeDefined()
    expect(screen.getByRole('menuitem', { name: 'Make captain' })).toBeDefined()
  })

  test('your own row offers no disable, another active member does', async () => {
    renderAdmin()

    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Julius' }))
    expect(screen.queryByRole('table')).toBeNull()
    expect(await screen.findByRole('menuitem', { name: 'Make captain' })).toBeDefined()
    expect(screen.queryByRole('menuitem', { name: 'Disable' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Cap' }))
    expect(await screen.findByRole('menuitem', { name: 'Disable' })).toBeDefined()
    expect(screen.getByRole('menuitem', { name: 'Demote' })).toBeDefined()
  })
})
