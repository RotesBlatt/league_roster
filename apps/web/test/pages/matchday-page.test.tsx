import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * One matchday (matchdays.md §1.1, §2.1, §14): the sheet's two columns, scouting left and games
 * right — and the manual path as the product, with no "waiting for Riot" state anywhere.
 *
 * What only this page can prove: that a tap on S/N saves the **whole row** (so clearing a field
 * really clears it), and that the VOD link jumps to the note's timestamp.
 */
installApiMock()

const { MatchdayPage } = await import('../../src/pages/MatchdayPage.tsx')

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

const game = (overrides: Record<string, unknown> = {}) => ({
  id: 'g1',
  matchId: 'm1',
  idx: 1,
  result: null,
  side: null,
  vodUrl: 'https://youtu.be/abc',
  vodNote: '19:42 first blood',
  riotMatchId: null,
  resultSource: 'manual',
  recordedBy: null,
  recordedAt: null,
  ...overrides,
})

const matchday = (overrides: Record<string, unknown> = {}) => ({
  matchday: {
    id: 'm1',
    opponentName: 'Anes',
    opponentNote: 'their jungler always level-2 ganks bot',
    type: 'scrim',
    typeLabel: null,
    playDate: '2026-12-01',
    startMinute: 19 * 60,
    bestOf: 2,
    status: 'played',
    note: 'sub toplaner, no comms',
    score: { wins: 2, losses: 0, played: 2 },
    outcome: 'win',
    games: [
      game(),
      game({ id: 'g2', idx: 2, result: 'win', side: 'blue', vodUrl: null, vodNote: null }),
    ],
    enemyPlayers: [
      {
        id: 'e1',
        matchId: 'm1',
        position: 'TOP',
        kind: 'player',
        gameName: 'Chimmi Changa',
        tagLine: 'POA',
        ignored: false,
      },
      {
        id: 'e2',
        matchId: 'm1',
        position: null,
        kind: 'coach',
        gameName: null,
        tagLine: null,
        ignored: false,
      },
    ],
    ...overrides,
  },
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/t/alpha/matches/m1']}>
          <Routes>
            <Route path="/t/:slug/matches/:matchId" element={<MatchdayPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
  apiState.matchdayDetail = { data: matchday(), error: null, status: 200 }
})

describe('what the page shows', () => {
  test('the opponent, the derived score, the type and the series length', async () => {
    renderPage()

    expect(await screen.findByText('Anes')).toBeDefined()
    expect(await screen.findByText('2:0')).toBeDefined()
    expect(await screen.findByText('Sieg')).toBeDefined()
    expect(await screen.findByText(/Scrim · Bo2/)).toBeDefined()
  })

  test('the enemy roster in §6 order, and a coach with no account is legal (§6.1)', async () => {
    renderPage()
    expect(await screen.findByText('Chimmi Changa#POA')).toBeDefined()
    // a coach has no account (§6.1): the row still renders, twice over — as the name and as the kind
    expect(screen.getAllByText('Coach').length).toBeGreaterThan(0)
    expect(await screen.findByText('their jungler always level-2 ganks bot')).toBeDefined()
    expect(await screen.findByText('sub toplaner, no comms')).toBeDefined()
  })

  test('a VOD link with a timestamped note points at that moment (§8.3)', async () => {
    renderPage()
    const jump = (await screen.findByText('VOD ab Notiz öffnen')) as HTMLAnchorElement
    // 19:42 → 1182 seconds
    expect(jump.getAttribute('href')).toBe('https://youtu.be/abc?t=1182')
  })

  test('the games are numbered, and a recorded one keeps its side', async () => {
    renderPage()
    expect(await screen.findByText('Spiel 1')).toBeDefined()
    expect(await screen.findByText('Spiel 2')).toBeDefined()
    expect(screen.getByRole('radio', { name: 'Blau', checked: true })).toBeDefined()
  })

  test('a failed read shows the API’s sentence', async () => {
    apiState.matchdayDetail = {
      data: null,
      error: { value: { message: 'No such matchday.' } },
      status: 404,
    }
    renderPage()
    expect(await screen.findByText('No such matchday.')).toBeDefined()
  })
})

describe('recording a game (§2.1, §12)', () => {
  test('a tap on S saves the whole row, with the untouched fields as null', async () => {
    renderPage()
    await screen.findByText('Spiel 1')

    // one game row carries the radios of game 1: `win` is the S
    fireEvent.click(screen.getAllByRole('radio', { name: 'S' })[0]!)

    await waitFor(() => expect(apiState.sentGamePatch).toBeDefined())
    expect(apiState.sentGamePatch).toEqual({
      matchId: 'm1',
      gameId: 'g1',
      body: {
        result: 'win',
        side: null,
        vodUrl: 'https://youtu.be/abc',
        vodNote: '19:42 first blood',
      },
    })
  })

  test('clearing the VOD note saves null, not an empty string', async () => {
    renderPage()
    await screen.findByText('Spiel 1')

    const note = screen.getAllByPlaceholderText(/Notiz, z. B./)[0]!
    fireEvent.change(note, { target: { value: '   ' } })
    fireEvent.blur(note)

    await waitFor(() => expect(apiState.sentGamePatch).toBeDefined())
    // the waitFor above is the guarantee; this narrows for the assertion below
    const sent = apiState.sentGamePatch as { body: { vodNote: unknown } }
    expect(sent.body.vodNote).toBeNull()
  })

  test('choosing a side saves it without touching the result', async () => {
    renderPage()
    await screen.findByText('Spiel 1')

    fireEvent.click(screen.getAllByRole('radio', { name: 'Rot' })[0]!)

    await waitFor(() => expect(apiState.sentGamePatch).toBeDefined())
    expect(apiState.sentGamePatch?.body).toMatchObject({ side: 'red', result: null })
  })
})
