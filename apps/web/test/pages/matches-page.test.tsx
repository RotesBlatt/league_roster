import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The matchday record as a member sees it (matchdays.md §1, §10, §12).
 *
 * The page is tested for what it **shows** and what it **sends**: the Bilanz numbers and the window
 * come from `archive.ts`'s unit tests, and the body shape from `matchday-form.ts`'s. What only the
 * page can prove is that those two are wired to the right things — including the team's today, not
 * the browser's.
 */
installApiMock()

const { MatchesPage } = await import('../../src/pages/MatchesPage.tsx')

const me: Me = {
  id: 'me',
  name: 'Anna',
  email: 'anna@test.local',
  image: null,
  teamId: 't1',
  teamSlug: 'alpha',
  role: 'member',
  status: 'active',
}

/** A team whose today is 2026-12-01: the 90-day window starts on 2026-09-03. */
const today = '2026-12-01'

const row = (
  id: string,
  playDate: string,
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> => ({
  id,
  opponentName: 'Anes',
  type: 'scrim',
  typeLabel: null,
  playDate,
  startMinute: 19 * 60,
  bestOf: 3,
  status: 'played',
  score: { wins: 2, losses: 0, played: 2 },
  outcome: 'win',
  ...overrides,
})

/** Two matchdays inside the window, one long outside it. */
const list = {
  today,
  matchdays: [
    row('m1', '2026-11-24'),
    row('m2', '2026-11-10', {
      score: { wins: 1, losses: 1, played: 2 },
      outcome: 'draw',
    }),
    row('m3', '2026-08-01', {
      score: { wins: 0, losses: 2, played: 2 },
      outcome: 'loss',
    }),
  ],
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/t/alpha/matches']}>
          <Routes>
            <Route path="/t/:slug/matches" element={<MatchesPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
  apiState.matchdayList = { data: list, error: null, status: 200 }
})

describe('what the page shows', () => {
  test('the last 90 days, per type, with matches and games as different numbers', async () => {
    renderPage()

    // the window drops m3: 1 win, 1 draw, 3:1 games, 75 %
    expect(await screen.findByText('1 S · 1 U · 0 N')).toBeDefined()
    expect(await screen.findByText('3 : 1')).toBeDefined()
    expect(await screen.findByText('75 %')).toBeDefined()

    // the fixture rows carry the derived score and the S/U/N badge (§16)
    expect(await screen.findByText('2:0')).toBeDefined()
    expect(await screen.findByText('S · Sieg')).toBeDefined()
    expect(await screen.findByText('U · Unentschieden')).toBeDefined()
    // and the one outside the window is not listed
    expect(screen.queryByText('0:2')).toBeNull()
  })

  test('"Alle" widens the view and the Bilanz with it (§10.4)', async () => {
    renderPage()
    await screen.findByText('1 S · 1 U · 0 N')

    fireEvent.click(screen.getByText('Alle'))

    expect(await screen.findByText('1 S · 1 U · 1 N')).toBeDefined()
    expect(await screen.findByText('3 : 3')).toBeDefined()
    expect(await screen.findByText('50 %')).toBeDefined()
    expect(await screen.findByText('0:2')).toBeDefined()
  })

  test('an empty archive says so instead of rendering a blank table', async () => {
    apiState.matchdayList = { data: { today, matchdays: [] }, error: null, status: 200 }
    renderPage()
    expect(await screen.findByText('Noch kein Matchday in diesem Zeitraum.')).toBeDefined()
  })

  test('a failed read shows the API’s sentence', async () => {
    apiState.matchdayList = {
      data: null,
      error: { value: { message: 'Kein Zugriff auf dieses Team.' } },
      status: 404,
    }
    renderPage()
    expect(await screen.findByText('Kein Zugriff auf dieses Team.')).toBeDefined()
  })
})

describe('the create form (§1.1, §7, §12)', () => {
  test('sends the wall clock, not an instant, and a null label for a non-"other" type', async () => {
    renderPage()
    await screen.findByText('Neuer Matchday')

    fireEvent.change(screen.getByLabelText('Gegner'), { target: { value: '  Anes  ' } })
    // the submit is disabled until the draft is valid, so wait for React to apply the change
    const submit = screen.getByRole('button', { name: 'Anlegen' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    fireEvent.click(submit)

    // the mutation runs a tick later than the click
    await waitFor(() => expect(apiState.sentMatchdayCreate).toBeDefined())
    expect(apiState.sentMatchdayCreate).toEqual({
      opponentName: 'Anes',
      type: 'scrim',
      typeLabel: null,
      // the team's today from the response, at 19:00 — no timezone math in the browser
      playDate: today,
      startMinute: 1140,
      bestOf: 3,
    })
  })

  test('a blank opponent blocks the submit instead of sending it', async () => {
    renderPage()
    await screen.findByText('Neuer Matchday')

    const submit = screen.getByRole('button', { name: 'Anlegen' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    expect(screen.getByText(/Ein Gegner wird gebraucht/)).toBeDefined()
  })
})
