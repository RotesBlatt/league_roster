import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The matchday record as one page (matchdays.md §1, §10, §13): the selected matchday on top, the
 * Bilanz as cards, and the fixtures split into **Anstehend / Vergangen** below.
 *
 * What only this page can prove: that "Ansehen" switches the detail through the URL, that the split
 * follows the team's today, and that the create form lives behind "+ Match" rather than on the page.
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

/** The team's today: 2026-12-01, so the 90-day window starts on 2026-09-03. */
const today = '2026-12-01'

const row = (id: string, playDate: string, overrides: Record<string, unknown> = {}) => ({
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
  // the row menu gates archive/delete by creator-or-captain (§12): the page's member is "me"
  createdBy: 'me',
  ...overrides,
})

const list = {
  today,
  matchdays: [
    // anstehend: today or later, not archived
    row('m4', '2026-12-05', {
      opponentName: 'Radiance',
      status: 'scheduled',
      outcome: 'incomplete',
      score: { wins: 0, losses: 0, played: 0 },
    }),
    // vergangen: inside the window, one win and one Bo2 draw. Erster belongs to someone else —
    // the row-menu test needs a row the page's member may not archive or delete (§12)
    row('m1', '2026-11-24', { opponentName: 'Erster', createdBy: 'other' }),
    row('m2', '2026-11-10', {
      opponentName: 'Zweiter',
      score: { wins: 1, losses: 1, played: 2 },
      outcome: 'draw',
    }),
    // vergangen and outside the 90-day window
    row('m3', '2026-08-01', {
      opponentName: 'Dritter',
      score: { wins: 0, losses: 2, played: 2 },
      outcome: 'loss',
    }),
  ],
}

const detail = (overrides: Record<string, unknown> = {}) => ({
  matchday: {
    id: 'm4',
    opponentName: 'Radiance',
    opponentNote: 'they first-pick Rell',
    type: 'scrim',
    typeLabel: null,
    playDate: '2026-12-05',
    startMinute: 19 * 60,
    bestOf: 3,
    status: 'scheduled',
    createdBy: 'me',
    draftUrl: null,
    multisearchUrl: 'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b',
    platform: 'euw1',
    note: null,
    score: { wins: 0, losses: 0, played: 0 },
    outcome: 'incomplete',
    games: [],
    enemyPlayers: [
      {
        id: 'e1',
        matchId: 'm4',
        position: 'TOP',
        kind: 'player',
        gameName: 'Chimmi Changa',
        tagLine: 'POA',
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
  apiState.teamList = {
    data: [{ id: 't1', slug: 'alpha', name: 'Alpha Five', shortName: null, role: 'member' }],
    error: null,
    status: 200,
  }
  apiState.matchdayList = { data: list, error: null, status: 200 }
  apiState.matchdayDetail = { data: detail(), error: null, status: 200 }
})

describe('the one-page layout (§13)', () => {
  test('the next matchday opens by default, with the sheet’s header', async () => {
    renderPage()

    expect(await screen.findByText('Alpha Five vs. Radiance')).toBeDefined()
    // the multisearch link lives in the scouting panel now, verbatim (§5.1, §9)
    const multisearch = (await screen.findByText('Gegner-Multisearch ↗')) as HTMLAnchorElement
    expect(multisearch.getAttribute('href')).toBe(
      'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b',
    )
    // #4: the role sentence is gone — EnemyTable's `–` is the only signal a role is missing
    expect(screen.queryByText('✓ Alle Accounts einer Rolle zugeordnet')).toBeNull()
    expect(screen.queryByText('Noch nicht alle Accounts haben eine Rolle')).toBeNull()
  })

  test('match type and result are tags by meaning, not badge pills', async () => {
    const { container } = renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    const win = screen.getByText('W')
    expect(win.getAttribute('data-shape')).toBe('chip')
    expect(win.getAttribute('data-tone')).toBe('success')

    expect(container.querySelector('[class*="mantine-Badge"]')).toBeNull()
  })

  test('anstehend holds today and later; vergangen holds the rest, newest first', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    expect(await screen.findByText('Anstehend')).toBeDefined()
    expect(await screen.findByText('Vergangen')).toBeDefined()

    // Radiance (upcoming) + the two past rows inside the window; Dritter is outside it
    expect(screen.getAllByRole('button', { name: 'Ansehen' })).toHaveLength(3)
    expect(screen.queryByText('Dritter')).toBeNull()
  })

  test('Anstehend and Vergangen sit side by side in one grid (§19 #10)', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    // the two fixture lists share a single grid container, so they render as two columns
    // instead of stacking into a long page
    const columns = await screen.findByTestId('fixture-columns')
    expect(columns.contains(screen.getByText('Anstehend'))).toBe(true)
    expect(columns.contains(screen.getByText('Vergangen'))).toBe(true)
  })

  test('the Bilanz is one card per type, matches and games as different numbers (§10.1, §10.2)', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    // one type here, so one card: 1 win + 1 draw from the window, 3:1 games, 75 %
    expect(await screen.findByText('1 W · 1 D · 0 L')).toBeDefined()
    expect(await screen.findByText('Games 3 : 1 · 75 % · 1 offen')).toBeDefined()
    // the row outside the window is not counted…
    expect(screen.queryByText('1 W · 1 D · 1 L')).toBeNull()
  })

  test('the page header is one full-width band with the window toggle and create action', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    const header = screen.getByTestId('matches-header')
    expect(within(header).getByText('Matches')).toBeDefined()
    expect(within(header).getByText('Letzte 90 Tage')).toBeDefined()
    expect(within(header).getByRole('button', { name: '+ Match' })).toBeDefined()
  })

  test('the header has one primary action and the rows keep their quiet action', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    const header = screen.getByTestId('matches-header')
    const create = within(header).getByRole('button', { name: '+ Match' })
    expect(create.getAttribute('data-variant')).toBe('filled')

    // the row's "Ansehen" is a quiet affordance; the row's selection already carries the emphasis,
    // so it must not be a second filled (or light) button competing with the header CTA
    for (const button of screen.getAllByRole('button', { name: 'Ansehen' })) {
      expect(button.getAttribute('data-variant')).toBe('subtle')
    }
  })

  test('the Bilanz sits inside the Matches header, right of the title, above the detail', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    const header = screen.getByTestId('matches-header')
    const strip = await screen.findByTestId('bilanz-strip')
    const title = within(header).getByRole('heading', { level: 2, name: 'Matches' })
    expect(header.contains(strip)).toBe(true)
    expect(strip.style.width).toBe('')
    // left of the toggle, right of the title behind a vertical divider
    expect(title.nextElementSibling).toBe(strip.previousElementSibling)
    expect(strip.previousElementSibling?.getAttribute('role')).toBe('separator')
    expect(strip.previousElementSibling?.getAttribute('aria-orientation')).toBe('vertical')
    expect(header.nextElementSibling?.contains(screen.getByTestId('matchday-header'))).toBe(true)
  })

  test('a lone Bilanz is a compact strip, not a stretched empty box', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    // one type in the window → one compact cell with a winrate bar; the strip does not grow
    // to fill the row the way the old equal-width cards did
    const strip = screen.getByTestId('bilanz-strip')
    expect(strip.closest('[data-grow]')).toBeNull()
    const cell = within(strip).getByTestId('bilanz-scrim')
    expect(cell.contains(screen.getByText('1 W · 1 D · 0 L'))).toBe(true)
    expect(within(cell).getByRole('progressbar')).toBeDefined()
  })

  test('"Alle" widens the cards and the lists (§10.4)', async () => {
    renderPage()
    await screen.findByText('Games 3 : 1 · 75 % · 1 offen')

    fireEvent.click(screen.getByText('Alle'))

    // the upcoming, unplayed matchday joins the window: 1 W · 1 D · 1 L and one open (§10.2)
    expect(await screen.findByText('1 W · 1 D · 1 L')).toBeDefined()
    expect(await screen.findByText('Games 3 : 3 · 50 % · 1 offen')).toBeDefined()
  })

  test('the selected fixture row is visibly marked, and "Ansehen" moves the mark (§14)', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    const rowOf = (opponent: string) =>
      screen.getByText(opponent).closest('tr') as HTMLTableRowElement

    await waitFor(() => expect(rowOf('Radiance').getAttribute('data-selected')).toBe('true'))
    expect(rowOf('Erster').getAttribute('data-selected')).toBeNull()

    fireEvent.click(within(rowOf('Erster')).getByRole('button', { name: 'Ansehen' }))

    await waitFor(() => expect(rowOf('Erster').getAttribute('data-selected')).toBe('true'))
    expect(rowOf('Radiance').getAttribute('data-selected')).toBeNull()
  })

  test('"Ansehen" switches the detail without leaving the page (§14)', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    // click the button in the row that names the matchday, not the nth button on the page
    const rowOf = (opponent: string) =>
      screen.getByText(opponent).closest('tr') as HTMLTableRowElement
    fireEvent.click(within(rowOf('Zweiter')).getByRole('button', { name: 'Ansehen' }))

    await waitFor(() => expect(apiState.sentMatchdayId).toBe('m2'))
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

describe('creating a matchday (§1.1, §12)', () => {
  test('"+ Match" opens the form, which sends the wall clock and a null label', async () => {
    renderPage()
    await screen.findByText('Anstehend')

    // the form is not on the page until it is asked for
    expect(screen.queryByLabelText('Gegner')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))
    // §19 #9: the type field is a Liga, not a "Wettbewerb" — a scrim is not a competition
    expect((await screen.findAllByLabelText('Liga')).length).toBeGreaterThan(0)
    fireEvent.change(await screen.findByLabelText('Gegner'), { target: { value: '  Anes  ' } })

    const submit = screen.getByRole('button', { name: 'Anlegen' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    fireEvent.click(submit)

    await waitFor(() => expect(apiState.sentMatchdayCreate).toBeDefined())
    expect(apiState.sentMatchdayCreate).toEqual({
      opponentName: 'Anes',
      type: 'scrim',
      typeLabel: null,
      playDate: today,
      startMinute: 1140,
      bestOf: 3,
      // §19 #8: the link field is optional — an untouched form sends null, not ''
      multisearchUrl: null,
    })
  })

  test('a pasted op.gg link travels with the create body (§19 #8)', async () => {
    renderPage()
    await screen.findByText('Anstehend')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))
    fireEvent.change(await screen.findByLabelText('Gegner'), { target: { value: 'Anes' } })

    const link = 'https://op.gg/de/lol/multisearch/euw2?summoners=Chimmi+Changa%23POA'
    fireEvent.change(screen.getByLabelText('OP.gg-Multisearch-Link'), {
      target: { value: link },
    })

    const submit = screen.getByRole('button', { name: 'Anlegen' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    fireEvent.click(submit)

    await waitFor(() => expect(apiState.sentMatchdayCreate).toBeDefined())
    expect(apiState.sentMatchdayCreate).toMatchObject({ multisearchUrl: link })
  })

  test('a blank opponent blocks the submit instead of sending it', async () => {
    renderPage()
    await screen.findByText('Anstehend')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))

    const submit = (await screen.findByRole('button', { name: 'Anlegen' })) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
  })

  test('a fresh form is quiet; the error appears once the opponent is touched (B7)', async () => {
    renderPage()
    await screen.findByText('Anstehend')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))

    // a fresh form shows no red error — the hint, and the disabled button, are the cues
    await screen.findByLabelText('Gegner')
    expect(screen.queryByText(/Ein Gegner wird gebraucht/)).toBeNull()
    expect(screen.getByText(/Die Spielzeilen entstehen/)).toBeDefined()
    expect((screen.getByRole('button', { name: 'Anlegen' }) as HTMLButtonElement).disabled).toBe(
      true,
    )

    // touch the opponent field — type, then clear — and the error appears
    const opponent = screen.getByLabelText('Gegner')
    fireEvent.change(opponent, { target: { value: 'A' } })
    fireEvent.change(opponent, { target: { value: '' } })
    expect(screen.getByText(/Ein Gegner wird gebraucht/)).toBeDefined()
  })
})

/**
 * §19 #7: right-click on a fixture row acts on the row without switching the detail first. The menu
 * carries Ansehen plus the header actions, greyed out for a member who may not use them (§12).
 */
describe('the row context menu (§19 #7)', () => {
  const rowOf = (name: string) => screen.getByText(name).closest('tr')!

  /**
   * Mantine's dropdown transition never reaches "entered" under happy-dom, so the open menu is
   * `display: none` there — role queries need `hidden: true`. The dropdown is only mounted while
   * the menu is open, so finding it still proves the right-click opened it.
   */
  const menuitem = (name: string) => screen.getByRole('menuitem', { name, hidden: true })
  const findMenuitem = (name: string) => screen.findByRole('menuitem', { name, hidden: true })

  test('right-click opens the menu with Ansehen and the header actions', async () => {
    renderPage()
    await screen.findByText('Anstehend')

    fireEvent.contextMenu(rowOf('Radiance'), { clientX: 120, clientY: 80 })

    expect(await screen.findByRole('menu', { hidden: true })).toBeTruthy()
    expect(menuitem('Ansehen')).toBeTruthy()
    expect(menuitem('Archivieren')).toBeTruthy()
    expect(menuitem('Löschen')).toBeTruthy()
  })

  test('Ansehen in the menu switches the detail without leaving the page', async () => {
    renderPage()
    await screen.findByText('Anstehend')

    // Radiance opens by default; Erster is a different row
    fireEvent.contextMenu(rowOf('Erster'), { clientX: 120, clientY: 80 })
    fireEvent.click(await findMenuitem('Ansehen'))

    await waitFor(() => expect(apiState.sentMatchdayId).toBe('m1'))
  })

  test('Archivieren patches that row’s status', async () => {
    renderPage()
    await screen.findByText('Anstehend')

    fireEvent.contextMenu(rowOf('Radiance'), { clientX: 120, clientY: 80 })
    fireEvent.click(await findMenuitem('Archivieren'))

    await waitFor(() =>
      expect(apiState.sentMatchdayPatch).toEqual({ matchId: 'm4', body: { status: 'archived' } }),
    )
  })

  test('Löschen is two taps: confirm inside the menu, then the row goes', async () => {
    renderPage()
    await screen.findByText('Anstehend')

    fireEvent.contextMenu(rowOf('Radiance'), { clientX: 120, clientY: 80 })
    fireEvent.click(await findMenuitem('Löschen'))

    // the first tap does not delete — it asks, inside the open menu
    expect(apiState.sentMatchdayDelete).toBeUndefined()
    fireEvent.click(await findMenuitem('Wirklich löschen'))

    await waitFor(() => expect(apiState.sentMatchdayDelete).toBe('m4'))
  })

  test('a member who did not create the row sees the actions greyed out (§12)', async () => {
    // Erster belongs to someone else; the page's member is not the captain
    renderPage()
    await screen.findByText('Anstehend')

    fireEvent.contextMenu(rowOf('Erster'), { clientX: 120, clientY: 80 })

    const archive = await findMenuitem('Archivieren')
    const del = menuitem('Löschen')
    expect((archive as HTMLButtonElement).disabled).toBe(true)
    expect((del as HTMLButtonElement).disabled).toBe(true)
    // Ansehen stays available — every member may look
    expect((menuitem('Ansehen') as HTMLButtonElement).disabled).toBe(false)
  })
})
