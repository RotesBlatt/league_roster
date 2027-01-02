import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * One matchday (matchdays.md §1.1, §2.1, §14): the sheet's two columns, scouting left and games
 * right — and the manual path as the product, with no "waiting for Riot" state anywhere.
 *
 * What only this page can prove: that a tap on S/N saves the **whole row** (so clearing a field
 * really clears it), and that the VOD link jumps to the note's timestamp.
 */
installApiMock()

const { MatchdayDetail } = await import('../../src/components/matchdays/MatchdayDetail.tsx')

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
    createdBy: 'me',
    platform: 'euw1',
    draftUrl: null,
    multisearchUrl: null,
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

function renderPage(h2h?: { wins: number; losses: number; considered: number } | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/t/alpha/matches']}>
          <MatchdayDetail slug="alpha" matchId="m1" h2h={h2h} />
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

// The labels rendered through the catalog, resolved once here so the assertions follow the copy
// instead of pinning one language's text.
const headerTitle = m.matchday_detail_title({ team: 'Alpha Five', opponent: 'Anes' })
const bestOf2 = m.matchday_detail_best_of({ bestOf: 2 })
const statusPlayed = m.matchday_detail_status_played()
const h2hScore = m.matchday_detail_h2h_score({ wins: 2, losses: 1 })
const h2hConsidered = m.matchday_detail_h2h_considered_other({ count: 3 })
const draftLink = m.matchday_detail_draft_link()
const watchFrom = m.matchday_games_watch_from({ label: '19:42' })
const gameRow1 = m.matchday_games_row({ idx: 1 })
const gameRow2 = m.matchday_games_row({ idx: 2 })
const sideAria = m.matchday_games_side_aria()
const sideBlue = m.matchday_games_side_blue()
const sideRed = m.matchday_games_side_red()
const gameNotePlaceholder = m.matchday_games_note_placeholder()
const archiveLabel = m.matchday_archive()
const deleteLabel = m.matchday_delete()
const confirmDeleteLabel = m.matchday_confirm_delete()
const unarchiveLabel = m.matchday_unarchive()

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
  apiState.teamList = {
    data: [{ id: 't1', slug: 'alpha', name: 'Alpha Five', shortName: null, role: 'member' }],
    error: null,
    status: 200,
  }
  apiState.matchdayDetail = { data: matchday(), error: null, status: 200 }
})

describe('what the page shows', () => {
  test('the header names the opponent, the type, the score and the series', async () => {
    renderPage()

    // the sheet's header: type tag, "<team> vs. X", derived score, outcome, and the meta line
    expect(await screen.findByText(headerTitle)).toBeDefined()
    expect(await screen.findByText('2:0')).toBeDefined()
    expect(await screen.findByText('Win')).toBeDefined()
    expect(await screen.findByText('Scrim')).toBeDefined()
    // the day, the time, the series and the state stay visible — as the meta line and the tags,
    // not as a four-fact grid
    expect(await screen.findByText(bestOf2)).toBeDefined()
    expect(screen.getByText(/19:00/)).toBeDefined()
    expect(screen.getByText(statusPlayed)).toBeDefined()
  })

  test('the header is one block: tags, title, meta line, and the score box beside them', async () => {
    renderPage()
    await screen.findByText(headerTitle)

    const header = screen.getByTestId('matchday-header')
    const title = within(header).getByRole('heading', { level: 2, name: headerTitle })
    const score = within(header).getByText('2:0')
    expect(title).toBeDefined()
    // the score box sits beside the title cluster, inside the same header block
    expect(header.contains(score)).toBe(true)
    expect(within(header).getByText('Win')).toBeDefined()
    expect(within(header).getByText(bestOf2)).toBeDefined()
  })

  test('the H2H tag appears beside the title when there is a rivalry', async () => {
    renderPage({ wins: 2, losses: 1, considered: 3 })

    expect(await screen.findByText(h2hScore)).toBeDefined()
  })

  test('the head-to-head count is visible text, not a hover-only title', async () => {
    renderPage({ wins: 2, losses: 1, considered: 3 })

    const h2h = await screen.findByText(h2hScore)
    expect(h2h.hasAttribute('title')).toBe(false)
    expect(screen.getByText(h2hConsidered)).toBeDefined()
  })

  test('no H2H tag without a decided history', async () => {
    renderPage()
    await screen.findByText(headerTitle)

    expect(screen.queryByText(/H2H/)).toBeNull()
  })

  test('a draft link shows as a pill in the header', async () => {
    apiState.matchdayDetail = {
      data: matchday({ draftUrl: 'https://drafter.lol/draft/alpha-vs-anes' }),
      error: null,
      status: 200,
    }
    renderPage()

    const link = (await screen.findByText(draftLink)) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://drafter.lol/draft/alpha-vs-anes')
    expect(link.getAttribute('target')).toBe('_blank')
  })

  test('a stored opponent link replaces the paste box, and "Change link" brings it back (§9)', async () => {
    apiState.matchdayDetail = {
      data: matchday({
        opponentMultisearchUrl: 'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b',
      }),
      error: null,
      status: 200,
    }
    renderPage()

    // the link, verbatim, and no paste box
    const link = (await screen.findByText('Opponent multisearch ↗')) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://op.gg/de/lol/multisearch/euw2?summoners=a%23b')
    expect(screen.queryByPlaceholderText(/multisearch link or Name#TAG/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Change link' }))
    expect(await screen.findByPlaceholderText(/multisearch link or Name#TAG/)).toBeDefined()
  })

  test('a new matchday against a known opponent fills its roster from the stored link', async () => {
    apiState.matchdayDetail = {
      data: matchday({
        opponentMultisearchUrl: 'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b',
        enemyPlayers: [],
      }),
      error: null,
      status: 200,
    }
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Import accounts from the link' }))

    await waitFor(() => expect(apiState.sentEnemyImport).toBeDefined())
    expect(apiState.sentEnemyImport).toEqual({
      matchId: 'm1',
      body: { multisearchUrl: 'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b' },
    })
  })

  test('our own roster is one op.gg click away, built from the Riot IDs (§8.1)', async () => {
    apiState.rosterList = {
      data: [
        { userId: 'me', account: { gameName: 'Anna', tagLine: 'EUW' } },
        { userId: 'u2', account: { gameName: 'Ben', tagLine: '1234' } },
        // a member without an account is skipped, not sent as a blank
        { userId: 'u3', account: null },
      ],
      error: null,
      status: 200,
    }
    renderPage()

    const link = (await screen.findByText('Our multisearch ↗')) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe(
      'https://www.op.gg/multisearch/euw?summoners=Anna%23EUW%2CBen%231234',
    )
  })

  test('the enemy roster in §6 order, and a coach with no account is legal (§6.1)', async () => {
    renderPage()
    expect(await screen.findByText('Chimmi Changa#POA')).toBeDefined()
    // a coach has no account (§6.1): the row still renders, twice over — as the name and as the kind
    expect(screen.getAllByText('Coach').length).toBeGreaterThan(0)
    expect(await screen.findByText('their jungler always level-2 ganks bot')).toBeDefined()
    // this day's note lives in its input, so it is read as a value rather than as text
    expect((screen.getByLabelText('Note for this matchday') as HTMLInputElement).value).toBe(
      'sub toplaner, no comms',
    )
  })

  test('a VOD link with a timestamped note points at that moment (§8.3)', async () => {
    renderPage()
    const jump = (await screen.findByText(watchFrom)) as HTMLAnchorElement
    expect(jump.getAttribute('href')).toBe('https://youtu.be/abc?t=1182')
  })

  test('the games are numbered, and a recorded one keeps its side', async () => {
    renderPage()
    expect(await screen.findByText(gameRow1)).toBeDefined()
    expect(await screen.findByText(gameRow2)).toBeDefined()
    // game 2 was played on blue, and the row shows it without opening anything
    const sides = screen.getAllByRole('button', { name: sideAria })
    expect(sides[1]?.textContent).toContain(sideBlue)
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

  test('the games and enemy tables scroll inside their own container, not the page', async () => {
    renderPage()
    await screen.findByText(gameRow1)

    for (const table of screen.getAllByRole('table')) {
      expect(table.closest('.mantine-TableScrollContainer-scrollContainer')).not.toBeNull()
    }
  })
})

describe('recording a game (§2.1, §12)', () => {
  test('a tap on W saves the whole row, with the untouched fields as null', async () => {
    renderPage()
    await screen.findByText(gameRow1)

    // B5: the W/L control is a segmented control now — one tap on the letter, not a dropdown
    fireEvent.click(screen.getAllByRole('radio', { name: 'W' })[0]!)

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
    await screen.findByText(gameRow1)

    const note = screen.getAllByPlaceholderText(gameNotePlaceholder)[0]!
    fireEvent.change(note, { target: { value: '   ' } })
    fireEvent.blur(note)

    await waitFor(() => expect(apiState.sentGamePatch).toBeDefined())
    // the waitFor above is the guarantee; this narrows for the assertion below
    const sent = apiState.sentGamePatch as { body: { vodNote: unknown } }
    expect(sent.body.vodNote).toBeNull()
  })

  test('choosing a side saves it without touching the result', async () => {
    renderPage()
    await screen.findByText(gameRow1)

    fireEvent.click(screen.getAllByRole('button', { name: sideAria })[0]!)
    fireEvent.click(screen.getByRole('option', { name: sideRed }))

    await waitFor(() => expect(apiState.sentGamePatch).toBeDefined())
    expect(apiState.sentGamePatch?.body).toMatchObject({ side: 'red', result: null })
  })
})

/**
 * The scouting side (§5, §6): paste, preview, confirm — and a role that moves the kind with it.
 *
 * The preview must be visible *before* the write, and the warnings must be the parser's, not a
 * repaired list (§5.2, §5.3).
 */
describe('the scouting panel (§5, §6)', () => {
  const URL_WITH_FOUR =
    'https://op.gg/de/lol/multisearch/euw2?summoners=Chimmi+Changa%23POA%2CEkstase%237575%2CJeremylord%23lord%2CSamuRat%23G314'

  test('the pasted link is previewed with its accounts and warnings, then imported verbatim', async () => {
    renderPage()
    await screen.findByText('Chimmi Changa#POA')

    const paste = screen.getByPlaceholderText(/multisearch link or Name#TAG/)
    fireEvent.change(paste, { target: { value: URL_WITH_FOUR } })

    // preview first: four accounts, and the parser's warning about a five-person roster
    expect(await screen.findByText('Ekstase#7575')).toBeDefined()
    expect(await screen.findByText(/a full roster has 5/)).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: /Import \(4\)/ }))

    await waitFor(() => expect(apiState.sentEnemyImport).toBeDefined())
    // the raw paste travels; the API runs the same parser (§5.2)
    expect(apiState.sentEnemyImport).toEqual({
      matchId: 'm1',
      body: { multisearchUrl: URL_WITH_FOUR },
    })
  })

  test('a plain Name#TAG list is imported as a list, not as a URL', async () => {
    renderPage()
    await screen.findByText('Chimmi Changa#POA')

    fireEvent.change(screen.getByPlaceholderText(/multisearch link or Name#TAG/), {
      target: { value: 'Chimmi Changa#POA\nEkstase#7575' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Import \(2\)/ }))

    await waitFor(() => expect(apiState.sentEnemyImport).toBeDefined())
    expect(apiState.sentEnemyImport).toEqual({
      matchId: 'm1',
      body: { accounts: 'Chimmi Changa#POA\nEkstase#7575' },
    })
  })

  test('a non-op.gg link is refused before anything is sent', async () => {
    renderPage()
    await screen.findByText('Chimmi Changa#POA')

    fireEvent.change(screen.getByPlaceholderText(/multisearch link or Name#TAG/), {
      target: { value: 'https://example.com/roster' },
    })

    expect(await screen.findByText(/Not an op.gg URL/)).toBeDefined()
    const button = screen.getByRole('button', { name: /Import \(0\)/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(apiState.sentEnemyImport).toBeUndefined()
  })

  test('every enemy account links to op.gg and deeplol on the team’s platform (§8.1)', async () => {
    renderPage()
    await screen.findByText('Chimmi Changa#POA')

    const opgg = screen.getByRole('link', { name: 'OP.gg' }) as HTMLAnchorElement
    const deeplol = screen.getByRole('link', { name: 'DeepLoL' }) as HTMLAnchorElement
    expect(opgg.getAttribute('href')).toBe('https://op.gg/lol/summoners/euw/Chimmi%20Changa-POA')
    expect(deeplol.getAttribute('href')).toBe(
      'https://www.deeplol.gg/summoner/euw/Chimmi%20Changa-POA',
    )
    // both open a new tab and leak no referrer
    expect(opgg.getAttribute('target')).toBe('_blank')
    expect(opgg.getAttribute('rel')).toBe('noopener noreferrer')
  })

  test('a coach with no account renders no profile link — not a dead one (§6.1)', async () => {
    renderPage()
    // wait on the player row, not on "Coach": that word is also an option in the `Type` select
    await screen.findByText('Chimmi Changa#POA')

    // one player row, one coach row: exactly one pair of links
    expect(screen.getAllByRole('link', { name: 'OP.gg' })).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: 'DeepLoL' })).toHaveLength(1)
  })

  test('assigning a role sends only the role (§6)', async () => {
    renderPage()
    await screen.findByText('Chimmi Changa#POA')

    // the first player is TOP; give them JGL
    const roleSelect = screen.getAllByRole('combobox', { name: 'Role' })[0]!
    fireEvent.click(roleSelect)
    // Mantine keeps every select's dropdown mounted, so scope the option to this select's listbox
    const listbox = document.getElementById(roleSelect.getAttribute('aria-controls')!)!
    const jungle = listbox.querySelector<HTMLElement>('[role="option"][value="JGL"]')
    expect(jungle).not.toBeNull()
    fireEvent.click(jungle!)

    await waitFor(() => expect(apiState.sentEnemyPatch).toBeDefined())
    expect(apiState.sentEnemyPatch).toEqual({
      matchId: 'm1',
      playerId: 'e1',
      body: { position: 'JGL' },
    })
  })

  test('marking a player as coach clears the position in the same patch (§6.1)', async () => {
    renderPage()
    await screen.findByText('Chimmi Changa#POA')

    fireEvent.click(screen.getAllByRole('button', { name: 'Type' })[0]!)
    fireEvent.click(screen.getByRole('option', { name: 'Coach' }))

    await waitFor(() => expect(apiState.sentEnemyPatch).toBeDefined())
    // the database CHECK would refuse a coach with a role, so both fields travel together
    expect(apiState.sentEnemyPatch).toEqual({
      matchId: 'm1',
      playerId: 'e1',
      body: { kind: 'coach', position: null },
    })
  })
})

/**
 * The owned actions (matchdays.md §9, §12): the note is anyone's to edit, archiving and deleting are
 * creator-or-captain, and the buttons are decided by the **shared** rule — never by a local copy.
 */
describe('metadata, archive and delete (§9, §12)', () => {
  test('the owned actions sit in the bottom actions row, not in the note strip (§19 #3)', async () => {
    renderPage()
    await screen.findByText('Notes & links')

    const archive = screen.getByRole('button', { name: archiveLabel })
    const remove = screen.getByRole('button', { name: deleteLabel })

    // the note strip: the smallest ancestor of the note input that also holds the strip's title
    const noteInput = screen.getByLabelText('Note for this matchday')
    const stripTitle = screen.getByText('Notes & links')
    let strip: Element | null = noteInput
    while (strip && !strip.contains(stripTitle)) strip = strip.parentElement
    expect(strip).not.toBeNull()

    // archive and delete act on the matchday, so they are not buried in the note's panel —
    // they sit in the actions row at the bottom of the detail
    expect(strip!.contains(archive)).toBe(false)
    expect(strip!.contains(remove)).toBe(false)
    expect(strip!.compareDocumentPosition(archive) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('a member edits this day’s note, and only the changed field is sent', async () => {
    renderPage()
    await screen.findByText('Notes & links')

    const note = screen.getByLabelText('Note for this matchday')
    fireEvent.change(note, { target: { value: 'jungler pathing was off' } })
    fireEvent.blur(note)

    await waitFor(() => expect(apiState.sentMatchdayPatch).toBeDefined())
    // the draft link was untouched, so it is not in the patch
    expect(apiState.sentMatchdayPatch).toEqual({
      matchId: 'm1',
      body: { note: 'jungler pathing was off' },
    })
  })

  test('the note strip has no save button — changes save on their own (§19 #11)', async () => {
    renderPage()
    await screen.findByText('Notes & links')

    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
  })

  test('leaving the note untouched sends nothing (§19 #11)', async () => {
    renderPage()
    await screen.findByText('Notes & links')

    const note = screen.getByLabelText('Note for this matchday')
    fireEvent.blur(note)

    // no trigger fired, so no request may land — give a stray one a moment to show up
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(apiState.sentMatchdayPatch).toBeUndefined()
  })

  test('the creator may archive and delete their own matchday', async () => {
    renderPage()
    await screen.findByText('Notes & links')

    expect(screen.getByRole('button', { name: archiveLabel })).toBeDefined()
    expect(screen.getByRole('button', { name: deleteLabel })).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: archiveLabel }))
    await waitFor(() => expect(apiState.sentMatchdayPatch).toBeDefined())
    expect(apiState.sentMatchdayPatch?.body).toEqual({ status: 'archived' })
  })

  test('a member who did not create it: no archive, no delete, but the note is still theirs', async () => {
    apiState.matchdayDetail = {
      data: matchday({ createdBy: 'someone-else' }),
      error: null,
      status: 200,
    }
    renderPage()
    await screen.findByText('Notes & links')

    expect(screen.queryByRole('button', { name: archiveLabel })).toBeNull()
    expect(screen.queryByRole('button', { name: deleteLabel })).toBeNull()
    expect((screen.getByLabelText('Note for this matchday') as HTMLTextAreaElement).disabled).toBe(
      false,
    )
  })

  test('deleting takes two taps, then sends the delete', async () => {
    renderPage()
    await screen.findByText('Notes & links')

    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    // two taps: the second one is the confirm, and nothing is sent before it
    const confirm = await screen.findByRole('button', { name: confirmDeleteLabel })
    expect(apiState.sentMatchdayDelete).toBeUndefined()

    fireEvent.click(confirm)
    await waitFor(() => expect(apiState.sentMatchdayDelete).toBeDefined())
    expect(apiState.sentMatchdayDelete).toBe('m1')
  })

  test('an archived matchday is frozen for a member, and says why (§12)', async () => {
    apiState.matchdayDetail = {
      data: matchday({ status: 'archived', createdBy: 'someone-else' }),
      error: null,
      status: 200,
    }
    renderPage()
    await screen.findByText('Notes & links')

    expect((screen.getByLabelText('Note for this matchday') as HTMLTextAreaElement).disabled).toBe(
      true,
    )
    expect(screen.getByText(/a captain has to unlock the matchday first/)).toBeDefined()
  })

  test('an archived matchday disables the game and scouting controls for a member (§12)', async () => {
    apiState.matchdayDetail = {
      data: matchday({ status: 'archived', createdBy: 'someone-else' }),
      error: null,
      status: 200,
    }
    renderPage()
    await screen.findByText('Chimmi Changa#POA')

    const result = screen.getAllByRole('radio', { name: 'W' })[0] as HTMLInputElement
    expect(result.disabled).toBe(true)
    const side = screen.getAllByRole('button', { name: sideAria })[0] as HTMLButtonElement
    expect(side.disabled).toBe(true)
    const note = screen.getAllByPlaceholderText(gameNotePlaceholder)[0] as HTMLInputElement
    expect(note.disabled).toBe(true)

    const role = screen.getAllByRole('combobox', { name: 'Role' })[0] as HTMLInputElement
    expect(role.disabled).toBe(true)
    const kind = screen.getAllByRole('button', { name: 'Type' })[0] as HTMLButtonElement
    expect(kind.disabled).toBe(true)
    const paste = screen.getByPlaceholderText(/multisearch link or Name#TAG/) as HTMLTextAreaElement
    expect(paste.disabled).toBe(true)
    const submit = screen.getByRole('button', { name: /Import \(0\)/ }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
  })

  test('a captain may unlock an archived matchday they did not create', async () => {
    apiState.me = { data: { ...me, role: 'captain' }, error: null, status: 200 }
    apiState.matchdayDetail = {
      data: matchday({ status: 'archived', createdBy: 'someone-else' }),
      error: null,
      status: 200,
    }
    renderPage()
    await screen.findByText('Notes & links')

    // frozen for the captain too: unarchive first, then edit
    expect((screen.getByLabelText('Note for this matchday') as HTMLInputElement).disabled).toBe(
      true,
    )
    expect(
      (screen.getAllByRole('combobox', { name: 'Role' })[0] as HTMLInputElement).disabled,
    ).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: unarchiveLabel }))
    await waitFor(() => expect(apiState.sentMatchdayPatch).toBeDefined())
    expect(apiState.sentMatchdayPatch?.body).toEqual({ status: 'scheduled' })
  })
})
