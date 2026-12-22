import { describe, expect, test } from 'bun:test'
import type { Me, TeamSummary } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock } from '../api-mock.ts'
import { installAuthMock } from '../auth-mock.ts'

/**
 * Regression: the header's links used to be built from `me.teamSlug`, which `/api/me` pins to
 * the *oldest* membership — so switching team changed the page but every nav link pointed back
 * at the old team. Links must follow the slug in the URL.
 *
 * The real `TeamSwitcher` renders here (stubbing it would clobber team-switcher.test.tsx, since
 * `mock.module` is process-wide); only the network edge is mocked, from api-mock.ts.
 */

installApiMock()
installAuthMock()

installAuthMock()

const { AppLayout } = await import('../../src/components/AppLayout.tsx')

// the account's oldest team is alpha, and it is what /api/me reports
const me: Me = {
  id: 'u1',
  name: 'Julius',
  email: 'j@test.local',
  image: null,
  teamId: 'id-alpha',
  teamSlug: 'alpha',
  role: 'captain',
  status: 'active',
}

function renderAt(pathname: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  // env="test": happy-dom gives every element a zero rect, so floating-ui marks the menu's
  // reference hidden and Mantine hides the dropdown — the menuitem query then only passes by
  // racing the floating update. env="test" renders transitions immediately and keeps the
  // dropdown visible, so the query is deterministic.
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[pathname]}>
          <Routes>
            <Route path="/t/:slug" element={<AppLayout me={me} />}>
              <Route path="roster" element={<div>roster body</div>} />
              <Route path="admin" element={<div>admin body</div>} />
              <Route path="profile" element={<div>profile body</div>} />
            </Route>
            <Route path="/new-team" element={<AppLayout me={me} />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

const hrefOf = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href')

describe('AppLayout navigation', () => {
  test('links stay in the team the URL names, not the oldest membership', () => {
    renderAt('/t/bravo/roster')

    expect(hrefOf(/Roster/)).toBe('/t/bravo/roster')
    expect(hrefOf(/Admin/)).toBe('/t/bravo/admin')
  })

  test('one more hop keeps the team: the next page does not drift back', () => {
    renderAt('/t/bravo/admin')

    expect(hrefOf(/Roster/)).toBe('/t/bravo/roster')
    expect(hrefOf(/Admin/)).toBe('/t/bravo/admin')
  })

  test('the user menu offers a way to the player’s own profile', async () => {
    renderAt('/t/bravo/roster')

    fireEvent.click(screen.getByRole('button', { name: /Julius/ }))

    expect(await screen.findByRole('menuitem', { name: /My profile/ })).toBeDefined()
  })

  test('“My profile” keeps the team the URL names', async () => {
    renderAt('/t/bravo/roster')

    fireEvent.click(screen.getByRole('button', { name: /Julius/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /My profile/ }))

    expect(await screen.findByText('profile body')).toBeDefined()
    expect(screen.getByRole('link', { name: /Roster/ }).getAttribute('href')).toBe(
      '/t/bravo/roster',
    )
  })

  test('outside /t/:slug the links fall back to the account’s team', () => {
    // /new-team has no slug in the path, so there is nothing better to offer than me.teamSlug
    renderAt('/new-team')

    expect(hrefOf(/Roster/)).toBe('/t/alpha/roster')
  })

  test('the current page is the tab marked as current, and only that one', () => {
    renderAt('/t/bravo/admin')

    expect(screen.getByRole('link', { name: /Admin/ }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: /Roster/ }).getAttribute('aria-current')).toBeNull()
  })

  test('header and main share one centred column width', () => {
    renderAt('/t/bravo/roster')

    const columns = [...document.querySelectorAll<HTMLElement>('*')].filter(
      (el) => el.style.maxWidth === '1240px',
    )
    // one for the header, one for the page body
    expect(columns.length).toBeGreaterThanOrEqual(2)
    expect(columns.some((el) => el.textContent?.includes('roster body'))).toBe(true)
    expect(columns.some((el) => el.querySelector('nav, a') !== null)).toBe(true)
  })
  test('the command bar carries the crest and the team wordmark, linked to the team home', async () => {
    // the mock's team list is empty by default; the wordmark names the team from it
    apiState.teamList = {
      data: [{ id: 'id-bravo', slug: 'bravo', name: 'Bravo', shortName: null, role: 'member' }],
      error: null,
      status: 200,
    }
    renderAt('/t/bravo/roster')

    // the crest monogram is decorative (aria-hidden), so the wordmark text is the accessible name
    const wordmark = await screen.findByRole('link', { name: 'Bravo' })
    expect(wordmark.getAttribute('href')).toBe('/t/bravo')
    expect(wordmark.querySelector('[aria-hidden]')).not.toBeNull()
  })

  test('the header does not fetch or show the champion patch chip', async () => {
    apiState.champions = {
      data: {
        patch: '16.23.1',
        previousPatch: '16.22.1',
        patchPublishedAt: 1_795_113_623_358,
        fetchedAt: 1_795_113_900_000,
        state: 'current',
        champions: [],
      },
      error: null,
      status: 200,
    }
    const before = apiState.calls.championsGet
    renderAt('/t/bravo/roster')

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(apiState.calls.championsGet).toBe(before)
    expect(screen.queryByText(/Patch 16/)).toBeNull()
  })
})

describe('AppLayout document title', () => {
  const bravo: TeamSummary = {
    id: 'id-bravo',
    slug: 'bravo',
    name: 'Bravo Squad',
    shortName: 'BS',
    role: 'captain',
  }

  test('the tab names the team the URL names, not a static placeholder', async () => {
    apiState.teamList = { data: [bravo], error: null, status: 200 }

    renderAt('/t/bravo/roster')

    await waitFor(() => expect(document.title).toBe('Bravo Squad'))
  })
})
