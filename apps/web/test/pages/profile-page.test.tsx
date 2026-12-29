import { beforeEach, describe, expect, test } from 'bun:test'
import type { Me, ProfileDto, RiotAccountDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The profile page: what it shows, and what a save actually sends. The thinking lives in
 * `profile-form.ts` (unit-tested); this pins the wiring — prefill, badges, bodies.
 */
installApiMock()

const { ProfilePage } = await import('../../src/pages/ProfilePage.tsx')

const me: Me = {
  id: 'u1',
  name: 'Julius',
  email: 'j@test.local',
  image: null,
  teamId: 't1',
  teamSlug: 'alpha',
  role: 'member',
  status: 'active',
}

const saved: ProfileDto = {
  displayName: 'Jules',
  preferredRole: 'JGL',
  birthday: '2001-07-14',
  updatedAt: 0,
}

const mainAccount: RiotAccountDto = {
  id: 'acc-1',
  gameName: 'Hide on bush',
  tagLine: 'EUW',
  platform: 'euw1',
  isMain: true,
  verifiedAt: null,
  unreadable: false,
  fetchedAt: null,
  reResolvedAt: null,
  summonerLevel: null,
  profileIconId: null,
  ranks: { solo: null, flex: null, ranked5: null },
}

const field = (name: string) => screen.getByRole('spinbutton', { name }) as HTMLInputElement

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/profile']}>
          <ProfilePage />
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
})

describe('the profile form', () => {
  test('opens with what was saved', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }

    renderPage()

    expect(await screen.findByDisplayValue('Jules')).toBeDefined()
    // the birthday is the console date control, showing DD-MM-YYYY segments
    expect(document.querySelector('input[type="date"]')).toBeNull()
    expect(field('Day').value).toBe('14')
    expect(field('Month').value).toBe('07')
    expect(field('Year').value).toBe('2001')
    // a description under every field keeps the three inputs the same height in the row
    expect(screen.getByText('Shown on the roster and in team stats')).toBeDefined()
  })

  test('changing the birthday saves it in YYYY-MM-DD', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.profileSave = { data: saved, error: null, status: 200 }

    renderPage()
    await screen.findByDisplayValue('Jules')
    fireEvent.change(field('Year'), { target: { value: '2002' } })

    await waitFor(() => expect(apiState.sentProfile).toMatchObject({ birthday: '2002-07-14' }), {
      timeout: 3000,
    })
  })

  test('the page uses the default 1240px column so the account row has room', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    const { container } = renderPage()

    await screen.findByDisplayValue('Jules')
    const wide = [...container.querySelectorAll<HTMLElement>('[style*="max-width"]')].find(
      (el) => el.style.maxWidth === '1240px',
    )
    expect(wide).toBeDefined()
    expect(wide?.textContent).toContain('My profile')
    expect(screen.getByRole('heading', { level: 1, name: 'My profile' })).toBeDefined()
  })

  test('the role field shows position glyphs for the selected role and every option', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    renderPage()

    await screen.findByDisplayValue('Jules')
    // the closed control shows the current role's glyph (JGL → jungle)
    expect(document.querySelector('img[src*="position-jungle"]')).toBeTruthy()

    fireEvent.click(screen.getByRole('combobox', { name: /Role/ }))
    for (const glyph of ['top', 'jungle', 'middle', 'bottom', 'utility']) {
      expect(document.querySelector(`img[src*="position-${glyph}"]`)).toBeTruthy()
    }
  })

  test('the sections sit on console panels with Add account as the one primary', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }
    const { container } = renderPage()

    await screen.findByDisplayValue('Jules')
    expect(container.querySelector('[class*="mantine-Card"]')).toBeNull()
    expect(screen.getByText('Player details')).toBeDefined()
    expect(screen.getByText('League accounts')).toBeDefined()

    const primaries = [...container.querySelectorAll('button')].filter(
      (button) => button.getAttribute('data-variant') === 'primary',
    )
    expect(primaries).toHaveLength(1)
    expect(primaries[0]?.textContent).toContain('Add account')
    expect(screen.getByRole('button', { name: 'Remove' }).getAttribute('data-variant')).toBe(
      'danger',
    )
  })

  test('a failed load says so, instead of showing an empty form', async () => {
    apiState.profile = {
      data: null,
      error: { value: { message: 'Not found' } },
      status: 404,
    }

    renderPage()

    expect(await screen.findByText(/Could not load your profile/)).toBeDefined()
  })

  test('with nothing saved yet, the Discord name is offered as the display name', async () => {
    apiState.profile = { data: null, error: null, status: 200 }

    renderPage()

    expect(await screen.findByDisplayValue('Julius')).toBeDefined()
    // no birthday is not an error, and the field stays empty with its hint
    expect(
      screen.getByText("Optional — used for the team's birthday list, and skippable"),
    ).toBeDefined()
    expect(field('Day').value).toBe('')
    expect(field('Day').placeholder).toBe('--')
  })

  test('editing saves itself after a pause, trimmed, with no Save button', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.profileSave = { data: saved, error: null, status: 200 }

    renderPage()

    const name = await screen.findByDisplayValue('Jules')
    // a real change (and surrounding spaces, to prove the save is trimmed)
    fireEvent.change(name, { target: { value: '  Jules2  ' } })
    // the button is gone on purpose: the form saves itself
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()

    await waitFor(
      () =>
        expect(apiState.sentProfile).toEqual({
          displayName: 'Jules2',
          preferredRole: 'JGL',
          birthday: '2001-07-14',
        }),
      { timeout: 3000 },
    )
  })
})

describe('the accounts list', () => {
  test('shows each account with its main and unverified markers', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }

    renderPage()

    expect(await screen.findByText('Hide on bush#EUW')).toBeDefined()
    expect(screen.getByText('main')).toBeDefined()
    expect(screen.getByText('unverified')).toBeDefined()
  })

  test('an account row can wrap on narrow screens', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }

    renderPage()

    const riotId = await screen.findByText('Hide on bush#EUW')
    const row = riotId.closest('.mantine-Group-root')?.parentElement
    expect(row?.style.getPropertyValue('--group-wrap')).toBe('wrap')
  })

  test('adding an account sends both halves of the Riot ID and the default platform', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }
    apiState.riotAccountAdd = { data: mainAccount, error: null, status: 200 }

    renderPage()

    fireEvent.change(await screen.findByLabelText('Game name'), {
      target: { value: ' Smurf ' },
    })
    fireEvent.change(screen.getByLabelText('Tag line'), { target: { value: 'EUW' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))

    await waitFor(() =>
      expect(apiState.sentAccount).toEqual({
        gameName: 'Smurf',
        tagLine: 'EUW',
        // EU West is the default until the select lands (next patch)
        platform: 'euw1',
      }),
    )
  })

  test('the last account cannot be removed here — that would bounce you to setup', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }

    renderPage()

    const remove = await screen.findByRole('button', { name: 'Remove' })
    expect(remove.hasAttribute('disabled')).toBe(true)
    // and it says why, rather than just refusing
    expect(screen.getByText(/at least one account/i)).toBeDefined()
  })

  test('with two accounts, either one can be removed', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = {
      data: [mainAccount, { ...mainAccount, id: 'acc-2', gameName: 'Smurf', isMain: false }],
      error: null,
      status: 200,
    }

    renderPage()

    const buttons = await screen.findAllByRole('button', { name: 'Remove' })
    expect(buttons.every((button) => !button.hasAttribute('disabled'))).toBe(true)
    fireEvent.click(buttons[0] as HTMLElement)

    await waitFor(() => expect(apiState.sentAccountId).toBe('acc-1'))
  })

  test('the main account offers no "set main" button, the others do', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = {
      data: [mainAccount, { ...mainAccount, id: 'acc-2', gameName: 'Smurf', isMain: false }],
      error: null,
      status: 200,
    }

    renderPage()

    expect(await screen.findByText('Smurf#EUW')).toBeDefined()
    expect(screen.getAllByRole('button', { name: 'Set main' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2)
  })

  const historyRows = () => [
    {
      queue: 'solo' as const,
      tier: 'PLATINUM' as const,
      division: 'IV' as const,
      lp: 20,
      recordedAt: Date.UTC(2026, 11, 28, 12),
    },
    {
      queue: 'solo' as const,
      tier: 'GOLD' as const,
      division: 'II' as const,
      lp: 45,
      recordedAt: Date.UTC(2026, 11, 1, 12),
    },
  ]

  test('expanding an account row loads its history with labelled axes and no change log', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }
    apiState.rankHistory = { data: historyRows(), error: null, status: 200 }

    const { container } = renderPage()
    await screen.findByText('Hide on bush#EUW')
    expect(apiState.calls.rankHistoryGet).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    expect(await screen.findByText('Emerald')).toBeDefined()
    expect(screen.getByText('Rank')).toBeDefined()
    expect(screen.getByText('Date')).toBeDefined()
    expect(screen.getByText('1 Dec')).toBeDefined()
    expect(screen.getByText('28 Dec')).toBeDefined()
    expect(screen.getByText('Gold')).toBeDefined()
    expect(apiState.sentRankHistoryId).toBe('acc-1')
    expect(apiState.calls.rankHistoryGet).toBe(1)
    expect(container.querySelector('svg[role="img"]')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Rank changes' })).toBeNull()
    expect(screen.queryByText('Platinum IV · 20 LP')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Hide history' }))
    expect(container.querySelector('svg[role="img"]')).toBeNull()
  })

  test('shows one graph per queue, next to each other', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }
    apiState.rankHistory = {
      data: [
        ...historyRows(),
        {
          queue: 'flex',
          tier: 'DIAMOND',
          division: 'III',
          lp: 4,
          recordedAt: Date.UTC(2026, 11, 20, 12),
        },
        {
          queue: 'ranked5',
          tier: 'EMERALD',
          division: 'IV',
          lp: 0,
          recordedAt: Date.UTC(2026, 11, 15, 12),
        },
      ],
      error: null,
      status: 200,
    }

    const { container } = renderPage()
    await screen.findByText('Hide on bush#EUW')
    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    expect(await screen.findByText('Ranked 5v5')).toBeDefined()
    expect(container.querySelectorAll('svg[role="img"]')).toHaveLength(3)
    expect(screen.getAllByText('Rank')).toHaveLength(3)
    expect(screen.getAllByText('Date')).toHaveLength(3)
  })

  test('hovering a line shows the left rank with its emblem', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }
    apiState.rankHistory = { data: historyRows(), error: null, status: 200 }

    const { container } = renderPage()
    await screen.findByText('Hide on bush#EUW')
    fireEvent.click(screen.getByRole('button', { name: 'History' }))
    await screen.findByText('Emerald')

    const line = container.querySelector('line[data-rank-line]')
    expect(line).toBeTruthy()

    fireEvent.mouseEnter(line as Element)
    expect(screen.getByRole('status').textContent).toContain('Solo · Gold II · 45 LP · 1 Dec 2026')
    expect(screen.queryByText(/Previous:|First recorded rank/)).toBeNull()
    expect(container.querySelector('img[src*="emblem-gold"]')).toBeTruthy()
    expect(screen.queryByText('Hover a point or line for details')).toBeNull()

    fireEvent.mouseLeave(container.querySelector('svg[role="img"]') as Element)
    expect(screen.getByRole('status').textContent).toBe('')
  })

  test('hovering a point shows that rank with its emblem', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }
    apiState.rankHistory = { data: historyRows(), error: null, status: 200 }

    const { container } = renderPage()
    await screen.findByText('Hide on bush#EUW')
    fireEvent.click(screen.getByRole('button', { name: 'History' }))
    await screen.findByText('Emerald')

    const points = container.querySelectorAll('circle[data-rank-point]')
    expect(points).toHaveLength(2)
    fireEvent.mouseEnter(points[1] as Element)

    expect(screen.getByRole('status').textContent).toContain(
      'Solo · Platinum IV · 20 LP · 28 Dec 2026',
    )
    expect(screen.queryByText(/Previous:|First recorded rank/)).toBeNull()
    expect(container.querySelector('img[src*="emblem-platinum"]')).toBeTruthy()
  })

  test('an account with no history says so instead of drawing an empty chart', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }
    apiState.rankHistory = { data: [], error: null, status: 200 }

    const { container } = renderPage()
    await screen.findByText('Hide on bush#EUW')

    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    expect(await screen.findByText('No rank changes recorded yet.')).toBeDefined()
    expect(container.querySelector('svg[role="img"]')).toBeNull()
  })
})

describe('the add-account form', () => {
  test('the fields align left when they wrap', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }

    renderPage()

    const add = await screen.findByRole('button', { name: 'Add account' })
    const row = add.closest<HTMLElement>('.mantine-Group-root')
    expect(row?.style.getPropertyValue('--group-justify')).toBe('flex-start')
  })

  test('a # sits between the two fields, so nobody types it themselves', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountList = { data: [mainAccount], error: null, status: 200 }

    renderPage()

    const gameName = await screen.findByLabelText('Game name')
    const tagLine = screen.getByLabelText('Tag line')
    const hash = screen.getByText('#')

    // reading order, not just presence: name, then #, then tag
    expect(gameName.compareDocumentPosition(hash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(hash.compareDocumentPosition(tagLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('adding an account is the check', () => {
  test('there is no separate Check button — one explicit action, one lookup', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }

    renderPage()
    await screen.findByLabelText('Game name')

    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add account' })).toBeTruthy()
  })

  test('after adding, the row shows what the server resolved', async () => {
    apiState.profile = { data: saved, error: null, status: 200 }
    apiState.riotAccountAdd = { data: mainAccount, error: null, status: 200 }
    // the add invalidates the list, and that refetch is the card the player sees
    apiState.riotAccountList = {
      data: [
        {
          ...mainAccount,
          verifiedAt: 1,
          fetchedAt: 1,
          summonerLevel: 512,
          ranks: {
            solo: { tier: 'GOLD', division: 'II', lp: 45 },
            flex: { tier: 'SILVER', division: 'IV', lp: 12 },
            ranked5: { tier: 'PLATINUM', division: 'IV', lp: 96 },
          },
        },
      ],
      error: null,
      status: 200,
    }

    renderPage()
    fireEvent.change(await screen.findByLabelText('Game name'), {
      target: { value: 'Hide on bush' },
    })
    fireEvent.change(screen.getByLabelText('Tag line'), { target: { value: 'EUW' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))

    expect(await screen.findByText('Solo Gold II')).toBeTruthy()
    expect(screen.getByText('Flex Silver IV')).toBeTruthy()
    expect(screen.getByText('5v5 Platinum IV')).toBeTruthy()
    expect(screen.queryByText(/45 LP/)).toBeNull()
    expect(screen.getByText('Level 512')).toBeTruthy()
  })
})
