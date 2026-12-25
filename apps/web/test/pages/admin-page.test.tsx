import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me, TeamSummary } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The admin page as a whole: which team decides captaincy, and where a save leaves you.
 * Report: renaming threw the captain into the roster instead of keeping them on the page.
 */

installApiMock()

const { AdminPage } = await import('../../src/pages/AdminPage.tsx')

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

/** Prints the URL, so "where did the save leave me?" is an assertion, not a guess. */
function LocationProbe() {
  return <div>at {useLocation().pathname}</div>
}

function RosterProbe() {
  const { slug } = useParams()
  return <div>roster of {slug}</div>
}

function renderAdmin(entry = '/t/alpha/admin') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <MantineProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}>
          <LocationProbe />
          <Routes>
            <Route path="/t/:slug/admin" element={<AdminPage />} />
            <Route path="/t/:slug/roster" element={<RosterProbe />} />
            <Route path="*" element={<div>fell through</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

const saveButton = () => screen.getByRole('button', { name: /save/i })

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
  apiState.teamList = { data: [alpha], error: null, status: 200 }
})

describe('AdminPage', () => {
  test('a save that changes the slug keeps the captain on the admin page', async () => {
    apiState.renameTeam = {
      data: { id: alpha.id, slug: 'neue-welle', name: 'Neue Welle', shortName: 'AL' },
      error: null,
      status: 200,
    }
    renderAdmin()

    fireEvent.change(await screen.findByLabelText('Team name'), {
      target: { value: 'Neue Welle' },
    })
    fireEvent.click(saveButton())

    // the URL is the assertion: "was I sent to the roster?" must not be answered by scanning
    // the document, because bun runs every test file in one process and another file's tree can
    // still be in document.body
    expect(await screen.findByText('at /t/neue-welle/admin')).toBeDefined()
  })

  // the bug behind this test: captaincy came from `GET /api/me`, which names the *oldest*
  // membership — so a captain whose oldest team was another one was redirected away here
  test('a captain of the team in the URL sees the page, even when /api/me names another', async () => {
    apiState.me = {
      data: { ...me, teamId: 'id-older', teamSlug: 'older', role: 'member' },
      error: null,
      status: 200,
    }
    apiState.teamList = {
      data: [alpha, { ...alpha, id: 'id-older', slug: 'older', name: 'Older', role: 'member' }],
      error: null,
      status: 200,
    }
    renderAdmin()

    expect(await screen.findByText('at /t/alpha/admin')).toBeDefined()
    expect(await screen.findByLabelText('Team name')).toBeDefined()
  })

  // the redirect used to name `/roster`, which is not a route: it fell through the catch-all and
  // landed on the *default* team's roster instead of this team's
  /**
   * A slug the list does not have cannot be judged. This is also the exact render a rename passes
   * through (the new row lands before the URL follows it), so acting on it is what threw the
   * captain to the roster of the slug they had just renamed away from.
   */
  test('a slug the list does not have gets an answer, not a redirect', async () => {
    const { container } = renderAdmin('/t/gone/admin')

    expect(await screen.findByText('This team is not available')).toBeDefined()
    expect(screen.getByText('at /t/gone/admin')).toBeDefined()
    expect(container.querySelector('[class*="mantine-Card"]')).toBeNull()
  })

  test('invites and members sit on console panels with console buttons', async () => {
    apiState.inviteList = {
      data: [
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
      ],
      error: null,
      status: 200,
    }
    apiState.memberList = {
      data: [
        {
          id: 'm1',
          name: 'Cap',
          email: '[EMAIL]',
          image: null,
          role: 'captain',
          status: 'active',
          createdAt: 0,
          hasRosterEntry: false,
          accounts: [],
          teamId: alpha.id,
        },
      ],
      error: null,
      status: 200,
    }
    const { container } = renderAdmin()

    await screen.findByText('for Julius')
    expect(container.querySelector('[class*="mantine-Card"]')).toBeNull()
    expect(screen.getByText('Invites')).toBeDefined()
    expect(screen.getByText('Members')).toBeDefined()
    expect(screen.getByRole('button', { name: /create/i }).getAttribute('data-variant')).toBe(
      'primary',
    )
  })

  test('a plain member is sent to this team’s roster, not the default team’s', async () => {
    apiState.me = { data: { ...me, role: 'member' }, error: null, status: 200 }
    apiState.teamList = { data: [{ ...alpha, role: 'member' }], error: null, status: 200 }
    renderAdmin()

    expect(await screen.findByText('at /t/alpha/roster')).toBeDefined()
    expect(await screen.findByText('roster of alpha')).toBeDefined()
  })

  test('invites and members are tags by meaning, not badge pills', async () => {
    apiState.memberList = {
      data: [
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
      ],
      error: null,
      status: 200,
    }
    apiState.inviteList = {
      data: [
        {
          id: 'i1',
          code: 'a',
          note: null,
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
          maxUses: 1,
          uses: 0,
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
          maxUses: 1,
          uses: 0,
          expiresAt: null,
          revokedAt: 1,
          createdAt: 0,
          createdByName: null,
          path: '/join/c',
        },
      ],
      error: null,
      status: 200,
    }
    const { container } = renderAdmin()

    const captain = await screen.findByText('captain')
    expect(captain.getAttribute('data-shape')).toBe('marker')
    expect(captain.getAttribute('data-tone')).toBe('gold')

    const member = screen.getByText('member')
    expect(member.getAttribute('data-shape')).toBe('inline')
    expect(member.getAttribute('data-tone')).toBe('neutral')

    const disabled = screen.getByText('disabled')
    expect(disabled.getAttribute('data-shape')).toBe('chip')
    expect(disabled.getAttribute('data-tone')).toBe('danger')

    const expired = screen.getByText('expired')
    expect(expired.getAttribute('data-shape')).toBe('chip')
    expect(expired.getAttribute('data-tone')).toBe('muted')

    const revoked = screen.getByText('revoked')
    expect(revoked.getAttribute('data-shape')).toBe('chip')
    expect(revoked.getAttribute('data-tone')).toBe('danger')

    // two active facts: the member's status (plain text) and the invite's state (primary chip)
    const activeTags = screen.getAllByText('active')
    expect(activeTags.some((el) => el.getAttribute('data-tone') === 'primary')).toBe(true)
    expect(activeTags.some((el) => el.getAttribute('data-shape') === 'inline')).toBe(true)
    expect(container.querySelector('[class*="mantine-Badge"]')).toBeNull()
  })

  test('member and invite row actions live behind a row overflow menu', async () => {
    apiState.memberList = {
      data: [
        {
          id: 'm1',
          name: 'Captain',
          email: 'c@example.com',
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
          email: 'o@example.com',
          image: null,
          role: 'member',
          status: 'disabled',
          createdAt: 0,
          hasRosterEntry: false,
          accounts: [],
          teamId: alpha.id,
        },
      ],
      error: null,
      status: 200,
    }
    apiState.inviteList = {
      data: [
        {
          id: 'i1',
          code: 'a',
          note: null,
          maxUses: 1,
          uses: 0,
          expiresAt: null,
          revokedAt: null,
          createdAt: 0,
          createdByName: null,
          path: '/join/a',
        },
      ],
      error: null,
      status: 200,
    }
    renderAdmin()
    await screen.findByText('Old')

    // no stray small buttons in the row: the actions sit behind the row's own menu trigger
    expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Re-enable' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull()

    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Old' }))
    const reenable = await screen.findByRole('menuitem', { name: 'Re-enable', hidden: true })
    expect(reenable).toBeTruthy()
    expect(await screen.findByRole('menuitem', { name: 'Make captain', hidden: true })).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: 'Actions for /join/a' }))
    expect(await screen.findByRole('menuitem', { name: /Copy/, hidden: true })).toBeTruthy()
    expect(await screen.findByRole('menuitem', { name: 'Revoke', hidden: true })).toBeTruthy()
  })
})
