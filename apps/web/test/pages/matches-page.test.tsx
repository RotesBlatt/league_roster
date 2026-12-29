import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import styles from '../../src/pages/MatchesPage.module.css'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The matchday record as one page (matchdays.md §1, §10, §13; ui-rework slice 7): the Bilanz as a
 * metric strip, then **master-detail** — the fixture list on the left, the selected matchday on the
 * right. What only this page can prove: that a list item switches the detail through the URL, that
 * the split follows the team's today, that the row actions survive the move into the ⋯ menu, and
 * that the create form lives behind "+ Match" rather than on the page.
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
  // each row fights a different opponent, so the H2H tag stays per-rivalry
  opponentId: `o-${id}`,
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
    // upcoming: today or later, not archived
    row('m4', '2026-12-05', {
      opponentName: 'Radiance',
      status: 'scheduled',
      outcome: 'incomplete',
      score: { wins: 0, losses: 0, played: 0 },
    }),
    // past: inside the window, one win and one Bo2 draw. Erster belongs to someone else —
    // the row-menu test needs a row the page's member may not archive or delete (§12)
    row('m1', '2026-11-24', { opponentName: 'Erster', createdBy: 'other' }),
    row('m2', '2026-11-10', {
      opponentName: 'Zweiter',
      score: { wins: 1, losses: 1, played: 2 },
      outcome: 'draw',
    }),
    // past and outside the 90-day window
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
      ,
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

/** the select button of one fixture item, by the opponent it names — anchored, because the ⋯
 * trigger's label ("Row actions for X") also contains the name */
const itemOf = (opponent: string) =>
  screen.getByRole('button', { name: new RegExp(`^${opponent}`) }) as HTMLElement

describe('MatchesPage header', () => {
  test('uses the shared page header, not a card, with a console primary create action', async () => {
    renderPage()

    const header = await screen.findByTestId('matches-header')
    expect(header.className).not.toContain('mantine-Paper')
    expect(screen.getByRole('heading', { level: 1, name: 'Matches' })).toBeDefined()
    expect(screen.getByRole('button', { name: /Match/ }).getAttribute('data-variant')).toBe(
      'primary',
    )
  })
})

describe('the metric strip (§10, slice 7)', () => {
  test('one card per type, matches and games as different numbers (§10.1, §10.2)', async () => {
    renderPage()

    // one type in the window: 1 win + 1 draw, 3:1 games, 75 %
    expect(await screen.findByText('1 W · 1 D · 0 L')).toBeDefined()
    expect(screen.getByText('Games 3 : 1 · 75 % · 1 unplayed')).toBeDefined()
    // the winrate bar survives the move into the card
    expect(screen.getByRole('progressbar', { name: 'Scrim Game-Winrate' })).toBeDefined()
    // the row outside the window is not counted…
    expect(screen.queryByText('1 W · 1 D · 1 L')).toBeNull()
  })

  test('the next fixture card names the upcoming matchday', async () => {
    renderPage()

    expect(await screen.findByText('Next fixture')).toBeDefined()
    expect(screen.getByText('vs. Radiance · Bo3')).toBeDefined()
  })

  test('"All" widens the cards and the lists (§10.4)', async () => {
    renderPage()
    await screen.findByText('Games 3 : 1 · 75 % · 1 unplayed')

    fireEvent.click(screen.getByRole('button', { name: 'All' }))

    // the upcoming, unplayed matchday joins the window: 1 W · 1 D · 1 L and one open (§10.2)
    expect(await screen.findByText('1 W · 1 D · 1 L')).toBeDefined()
    expect(await screen.findByText('Games 3 : 3 · 50 % · 1 unplayed')).toBeDefined()
  })
})

describe('master-detail (§13, slice 7)', () => {
  test('the next matchday opens by default, beside the list', async () => {
    renderPage()

    expect(await screen.findByText('Alpha Five vs. Radiance')).toBeDefined()
    expect(screen.getByText('Upcoming')).toBeDefined()
    expect(screen.getByText('Past')).toBeDefined()
  })

  test('upcoming holds today and later; past holds the rest, newest first', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    // Radiance (upcoming) + the two past rows inside the window; Dritter is outside it
    expect(itemOf('Radiance')).toBeDefined()
    expect(itemOf('Erster')).toBeDefined()
    expect(itemOf('Zweiter')).toBeDefined()
    expect(screen.queryByText('Dritter')).toBeNull()
  })

  test('the selected item is visibly marked, and clicking an item moves the mark (§14)', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    expect(itemOf('Radiance').getAttribute('data-selected')).toBe('true')
    expect(itemOf('Erster').getAttribute('data-selected')).toBeNull()

    fireEvent.click(itemOf('Erster'))

    await waitFor(() => expect(itemOf('Erster').getAttribute('data-selected')).toBe('true'))
    expect(itemOf('Radiance').getAttribute('data-selected')).toBeNull()
  })

  test('an item click switches the detail without leaving the page (§14)', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    fireEvent.click(itemOf('Zweiter'))

    await waitFor(() => expect(apiState.sentMatchdayId).toBe('m2'))
  })

  test('the detail shows the H2H tag of the selected matchday, computed from the whole list', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    // Radiance has no decided history yet — no tag
    expect(screen.queryByText(/H2H/)).toBeNull()

    // Erster is one past win against its opponent — the tag reads the whole rivalry
    fireEvent.click(itemOf('Erster'))
    await waitFor(() => expect(apiState.sentMatchdayId).toBe('m1'))
    expect(await screen.findByText('H2H 1–0')).toBeDefined()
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

/**
 * §19 #7, now behind the ⋯ button: the menu carries View plus the row actions, greyed out for a
 * member who may not use them (§12). Delete asks twice, inside the open menu.
 */
describe('the row menu (§19 #7)', () => {
  /**
   * Mantine's dropdown transition never reaches "entered" under happy-dom, so the open menu is
   * `display: none` there — role queries need `hidden: true`. The dropdown is only mounted while
   * the menu is open, so finding it still proves the button opened it.
   */
  const menuitem = (name: string) => screen.getByRole('menuitem', { name, hidden: true })
  const findMenuitem = (name: string) => screen.findByRole('menuitem', { name, hidden: true })

  const openMenuOf = async (opponent: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Row actions for ${opponent}` }))
    expect(await screen.findByRole('menu', { hidden: true })).toBeTruthy()
  }

  test('the ⋯ button opens the menu with View and the row actions', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    await openMenuOf('Radiance')

    expect(menuitem('View')).toBeTruthy()
    expect(menuitem('Archive')).toBeTruthy()
    expect(menuitem('Delete')).toBeTruthy()
  })

  test('View in the menu switches the detail without leaving the page', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    await openMenuOf('Erster')
    fireEvent.click(await findMenuitem('View'))

    await waitFor(() => expect(apiState.sentMatchdayId).toBe('m1'))
  })

  test('Archive patches that row’s status', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    await openMenuOf('Radiance')
    fireEvent.click(await findMenuitem('Archive'))

    await waitFor(() =>
      expect(apiState.sentMatchdayPatch).toEqual({ matchId: 'm4', body: { status: 'archived' } }),
    )
  })

  test('Delete is two taps: confirm inside the menu, then the row goes', async () => {
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    await openMenuOf('Radiance')
    fireEvent.click(await findMenuitem('Delete'))

    // the first tap does not delete — it asks, inside the open menu
    expect(apiState.sentMatchdayDelete).toBeUndefined()
    fireEvent.click(await findMenuitem('Confirm delete'))

    await waitFor(() => expect(apiState.sentMatchdayDelete).toBe('m4'))
  })

  test('a member who did not create the row sees the actions greyed out (§12)', async () => {
    // Erster belongs to someone else; the page's member is not the captain
    renderPage()
    await screen.findByText('Alpha Five vs. Radiance')

    await openMenuOf('Erster')

    const archive = await findMenuitem('Archive')
    const del = menuitem('Delete')
    expect((archive as HTMLButtonElement).disabled).toBe(true)
    expect((del as HTMLButtonElement).disabled).toBe(true)
    // View stays available — every member may look
    expect((menuitem('View') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('creating a matchday (§1.1, §12)', () => {
  test('"+ Match" opens the form, which sends the wall clock and a null label', async () => {
    renderPage()
    await screen.findByText('Upcoming')

    // the form is not on the page until it is asked for
    expect(screen.queryByLabelText('Opponent')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))
    // §19 #9: the type field is a Liga, not a "Wettbewerb" — a scrim is not a competition
    expect((await screen.findAllByLabelText('Liga')).length).toBeGreaterThan(0)
    fireEvent.change(await screen.findByLabelText('Opponent'), { target: { value: '  Anes  ' } })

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

  test("Liga and Serie are console selects: a button that opens the page's list", async () => {
    renderPage()
    await screen.findByText('Upcoming')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))

    // the console select's control is a button — a combobox input is not one
    fireEvent.click(await screen.findByRole('button', { name: 'Liga' }))
    // the list opens with the type options; picking "Other" reveals the Label field
    fireEvent.click(screen.getByRole('option', { name: 'Other' }))
    expect(await screen.findByLabelText('Label')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Serie' }))
    fireEvent.click(screen.getByRole('option', { name: 'Bo5' }))
    expect(screen.getByRole('button', { name: 'Serie' }).textContent).toContain('Bo5')
  })

  test('a pasted op.gg link travels with the create body (§19 #8)', async () => {
    renderPage()
    await screen.findByText('Upcoming')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))
    fireEvent.change(await screen.findByLabelText('Opponent'), { target: { value: 'Anes' } })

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
    await screen.findByText('Upcoming')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))

    const submit = (await screen.findByRole('button', { name: 'Anlegen' })) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
  })

  test('the modal stays top-aligned and lg-sized, with its form body scrolling internally', async () => {
    renderPage()
    await screen.findByText('Upcoming')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))
    await screen.findByLabelText('Opponent')

    const dialog = screen.getByRole('dialog')
    const root = dialog.parentElement?.parentElement as HTMLElement
    expect(document.querySelector('[data-centered]')).toBeNull()
    expect(root.style.getPropertyValue('--modal-size')).toContain('lg')

    const contentClass = styles.modalContent ?? ''
    const bodyClass = styles.modalBody ?? ''
    expect(contentClass).not.toBe('')
    expect(bodyClass).not.toBe('')
    expect(dialog.classList.contains(contentClass)).toBe(true)
    const body = dialog.querySelector(`.${bodyClass}`)
    expect(body?.contains(screen.getByLabelText('Opponent'))).toBe(true)
  })

  test('a fresh form is quiet; the error appears once the opponent is touched (B7)', async () => {
    renderPage()
    await screen.findByText('Upcoming')
    fireEvent.click(screen.getByRole('button', { name: '+ Match' }))

    // a fresh form shows no red error — the hint, and the disabled button, are the cues
    await screen.findByLabelText('Opponent')
    expect(screen.queryByText(/An opponent is needed/)).toBeNull()
    expect(screen.getByText(/The game rows arrive/)).toBeDefined()
    expect((screen.getByRole('button', { name: 'Anlegen' }) as HTMLButtonElement).disabled).toBe(
      true,
    )

    // touch the opponent field — type, then clear — and the error appears
    const opponent = screen.getByLabelText('Opponent')
    fireEvent.change(opponent, { target: { value: 'A' } })
    fireEvent.change(opponent, { target: { value: '' } })
    expect(screen.getByText(/An opponent is needed/)).toBeDefined()
  })
})
