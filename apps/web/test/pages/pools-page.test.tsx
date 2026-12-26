import { beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { Me, PoolPersonDto } from '@lol/api/schema-types'
import { emptyPoolLists } from '@lol/shared'
import { MantineProvider } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { poolBoardRowCount } from '../../src/lib/pools/pool-bands.ts'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The pool page's write half (champion-pools.md §7, §8). What is worth a DOM here — and could not
 * be proven by the pure `pool-edit` / `pool-save` tests — is the **wiring**:
 *
 * - only *my* column gets handles, decided by the shared `canEditPool`;
 * - a menu move changes the draft, and Save sends the whole pool with the version this page read;
 * - a stale `409` drops the draft so the stored pool is shown, instead of overwriting it.
 */
installApiMock()

const { PoolsPage } = await import('../../src/pages/PoolsPage.tsx')

const me: Me = {
  id: 'u1',
  name: 'Me',
  email: 'me@test.local',
  image: null,
  teamId: 't1',
  teamSlug: 'alpha',
  role: 'member',
  status: 'active',
}

const person = (overrides: Partial<PoolPersonDto> = {}): PoolPersonDto => ({
  userId: 'u1',
  displayName: 'Me',
  role: 'TOP',
  isActive: true,
  version: 3,
  // a saved pool always has a header, so it always has an age (only `mate` never saved)
  updatedAt: Date.now() - 3 * 86_400_000,
  lists: { ...emptyPoolLists(), main: [1, 2] },
  ...overrides,
})

const mine = person()
const mate = person({
  userId: 'u2',
  displayName: 'Mate',
  role: 'MID',
  version: 0,
  updatedAt: null,
  lists: emptyPoolLists(),
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/t/alpha/pools']}>
          <Routes>
            <Route path="/t/:slug/pools" element={<PoolsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

/**
 * Notifications are spied, not mocked at module level, and never mounted: a real Mantine
 * notification keeps its `autoClose` timer alive, which made the 409 test wait ~9s for nothing.
 * The spy is also the better assertion — "what did the page tell the user" is the behaviour.
 */
let notify: ReturnType<typeof spyOn<typeof notifications, 'show'>>

/** The chips carry `aria-roledescription="sortable"` only in the editable column. */
const sortableChips = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[aria-roledescription="sortable"]'))

/** The actions are a context menu on the chip now — no corner button to click. */
const openChipMenu = (index = 0) => fireEvent.contextMenu(sortableChips()[index]!)

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
  apiState.poolsList = { data: { people: [mine, mate] }, error: null, status: 200 }
  // `show` returns the notification id; nothing reads it here, but the signature is the signature
  notify = spyOn(notifications, 'show').mockImplementation(() => 'test-notification')
})

describe('read', () => {
  test('one column per person, four bands each, and the never-saved column says so', async () => {
    renderPage()

    expect(await screen.findByText('Me')).toBeTruthy()
    expect(screen.getByText('Mate')).toBeTruthy()
    // four band headings per column, two columns; the capitals are CSS (`tt`), not the text
    expect(screen.getAllByText('Main')).toHaveLength(2)
    expect(screen.getAllByText('Situational')).toHaveLength(2)
    expect(screen.getAllByText('Blind-pickable')).toHaveLength(2)
    expect(screen.getAllByText('Learning')).toHaveLength(2)
    // the learning band is divided off, once per column, and nothing else is
    expect(screen.getAllByRole('separator')).toHaveLength(2)
    // the age line distinguishes "never saved" from "saved a while ago"
    expect(screen.getByText('no pool yet')).toBeTruthy()
    // one of two columns is filled
    expect(screen.getByText('1 of 2 filled their pool')).toBeTruthy()
    // my own column is marked with a primary chip, not a badge pill
    const mine = screen.getByText('you')
    expect(mine.getAttribute('data-shape')).toBe('chip')
    expect(mine.getAttribute('data-tone')).toBe('primary')
  })

  test('the header carries the ? legend with all four band meanings', async () => {
    renderPage()

    const legend = await screen.findByRole('tooltip')
    expect(legend.textContent).toContain('Main — your default answer')
    expect(legend.textContent).toContain('Situational — into specific matchups')
    expect(legend.textContent).toContain('Blind-pickable — safe into anything')
    // the legend includes the learning band alongside the three pickable bands
    expect(legend.textContent).toContain('Learning')
  })

  test('the header carries no crumb', async () => {
    renderPage()

    await screen.findByText('Champion pools')
    // the header is the title and its actions — nothing sits above the title
    expect(screen.queryByText('Team alpha / Pools')).toBeNull()
  })

  test('the status pill counts every pick on the team', async () => {
    renderPage()

    // mine has two mains, the mate has none
    expect(await screen.findByText('2 picks')).toBeTruthy()
  })

  test('the pill says saving… while a write is in flight', async () => {
    apiState.pending.poolsSave = true
    apiState.champions = {
      data: {
        patch: '16.23.1',
        previousPatch: null,
        patchPublishedAt: null,
        fetchedAt: null,
        state: 'current',
        champions: [
          {
            championId: 103,
            name: 'Ahri',
            slug: 'ahri',
            iconUrl: 'https://cdn/103.png',
            positions: [],
            roles: [],
          },
        ],
      },
      error: null,
      status: 200,
    }

    renderPage()

    fireEvent.click((await screen.findAllByLabelText('Add a champion to Main'))[0]!)
    fireEvent.change(await screen.findByPlaceholderText('Search a champion…'), {
      target: { value: 'ahri' },
    })
    fireEvent.click(await screen.findByText('Ahri'))

    // the write never settles, so the saving state is on screen until the test ends — and it is
    // the *pill* that says so, not a stray text node
    const saving = await screen.findByText('saving…')
    expect(saving.closest('[data-tone]')).toBeTruthy()
  })

  test('the board carries a hint line above the grid', async () => {
    renderPage()

    expect(await screen.findByText('Drag to reorder inside a band.')).toBeTruthy()
  })

  test('each column header carries the role glyph, the role, the name and the pick count', async () => {
    renderPage()

    // the count is every chip in the column: mine has two mains, the mate has none
    expect(await screen.findByLabelText('2 picks')).toBeTruthy()
    expect(screen.getByLabelText('0 picks')).toBeTruthy()
    // the role glyph is League's position art, not a word
    expect(document.querySelector('img[src*="position-top"]')).toBeTruthy()
  })
})

describe('how a champion is drawn', () => {
  test('MAIN icons render full size while the secondary bands render at half size', async () => {
    apiState.champions = {
      data: {
        patch: '16.23.1',
        previousPatch: null,
        patchPublishedAt: null,
        fetchedAt: null,
        state: 'current',
        champions: [
          {
            championId: 1,
            name: 'Annie',
            slug: 'annie',
            iconUrl: 'https://cdn/1.png',
            positions: [],
            roles: [],
          },
          {
            championId: 2,
            name: 'Ahri',
            slug: 'ahri',
            iconUrl: 'https://cdn/2.png',
            positions: [],
            roles: [],
          },
          {
            championId: 3,
            name: 'Akali',
            slug: 'akali',
            iconUrl: 'https://cdn/3.png',
            positions: [],
            roles: [],
          },
          {
            championId: 4,
            name: 'Yasuo',
            slug: 'yasuo',
            iconUrl: 'https://cdn/4.png',
            positions: [],
            roles: [],
          },
        ],
      },
      error: null,
      status: 200,
    }
    apiState.poolsList = {
      data: {
        people: [
          person({
            lists: { main: [1], situational: [2], blind: [3], wip: [4] },
          }),
        ],
      },
      error: null,
      status: 200,
    }

    renderPage()

    const iconWidth = async (name: string) =>
      (await screen.findByTitle(name)).querySelector('img')?.style.width

    // Mantine emits pixel sizes as rem-based calc values; 3.5rem = 56px, 1.75rem = 28px
    expect(await iconWidth('Annie')).toBe('calc(3.5rem * var(--mantine-scale))')
    expect(await iconWidth('Ahri')).toBe('calc(1.75rem * var(--mantine-scale))')
    expect(await iconWidth('Akali')).toBe('calc(1.75rem * var(--mantine-scale))')
    expect(await iconWidth('Yasuo')).toBe('calc(1.75rem * var(--mantine-scale))')
  })

  test('every column places the same band segments in the same shared grid rows', async () => {
    apiState.poolsList = {
      data: {
        people: [
          person({ lists: { ...emptyPoolLists(), main: [1, 2, 3, 4, 5, 6, 7] } }),
          person({
            userId: 'u2',
            displayName: 'Mate',
            role: 'MID',
            lists: { ...emptyPoolLists(), main: [1] },
          }),
        ],
      },
      error: null,
      status: 200,
    }

    renderPage()
    await screen.findByText('Mate')

    const columns = Array.from(document.querySelectorAll('[data-pool-column]'))
    expect(columns).toHaveLength(2)
    for (const column of columns) {
      // one direct grid child per shared row, regardless of each band's chip count
      expect(column.children).toHaveLength(poolBoardRowCount())
      expect(column.children[1]?.textContent).toContain('Main')
      expect(column.children[2]?.textContent).toContain('Situational')
      expect(column.children[3]?.textContent).toContain('Blind-pickable')
      expect(column.children[4]?.getAttribute('role')).toBe('separator')
      expect(column.children[5]?.textContent).toContain('Learning')
    }
  })

  test('a band is icon-only: the name is the label and the tooltip, never body text', async () => {
    apiState.champions = {
      data: {
        patch: '16.23.1',
        previousPatch: null,
        patchPublishedAt: null,
        fetchedAt: null,
        state: 'current',
        champions: [
          {
            championId: 1,
            name: 'Annie',
            slug: 'annie',
            iconUrl: 'https://cdn/1.png',
            positions: [],
            roles: [],
          },
        ],
      },
      error: null,
      status: 200,
    }

    renderPage()

    // the icon carries the name for hover and assistive tech…
    expect((await screen.findAllByTitle('Annie')).length).toBeGreaterThan(0)
    // …but it is not printed next to it: the chip is the icon
    expect(screen.queryByText('Annie')).toBeNull()
  })
})

describe('editing your own column', () => {
  test('the five role slots are always drawn, empty ones included', async () => {
    renderPage()

    // mine is TOP, the mate is MID, so JGL / ADC / SUP have nobody: three empty slots, not a
    // three-column page that shrinks and grows as people join
    await waitFor(() => expect(screen.getAllByText('no player yet')).toHaveLength(3))
  })

  test('only my column has handles — the others are reads', async () => {
    renderPage()

    // one add button per editable band (Main, Situational, Blind, Learning) = 4, exactly once
    expect(await screen.findAllByLabelText(/^Add a champion to/)).toHaveLength(4)
    // and only my two chips are sortable; the other column's are plain reads
    await waitFor(() => expect(sortableChips()).toHaveLength(2))
  })

  test('the + opens a one-column popover list that searches, and the pick lands in the draft', async () => {
    apiState.champions = {
      data: {
        patch: '16.23.1',
        previousPatch: null,
        patchPublishedAt: null,
        fetchedAt: null,
        state: 'current',
        champions: [
          {
            championId: 103,
            name: 'Ahri',
            slug: 'ahri',
            iconUrl: 'https://cdn/103.png',
            positions: [],
            roles: [],
          },
        ],
      },
      error: null,
      status: 200,
    }

    renderPage()

    fireEvent.click((await screen.findAllByLabelText('Add a champion to Main'))[0]!)
    // a single column list with a search field, not a modal covering the page
    expect(await screen.findByPlaceholderText('Search a champion…')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Search a champion…'), {
      target: { value: 'ahri' },
    })
    fireEvent.click(await screen.findByText('Ahri'))

    // autosave: no Save button, the pick is written as it is made
    await waitFor(() =>
      expect(apiState.sentPool).toEqual({
        version: 3,
        lists: { ...emptyPoolLists(), main: [1, 2, 103] },
      }),
    )
  })

  test('a champion already in the list says so visibly, not only in a disabled title', async () => {
    apiState.champions = {
      data: {
        patch: '16.23.1',
        previousPatch: null,
        patchPublishedAt: null,
        fetchedAt: null,
        state: 'current',
        champions: [
          {
            championId: 1,
            name: 'Annie',
            slug: 'annie',
            iconUrl: 'https://cdn/1.png',
            positions: [],
            roles: [],
          },
          {
            championId: 103,
            name: 'Ahri',
            slug: 'ahri',
            iconUrl: 'https://cdn/103.png',
            positions: [],
            roles: [],
          },
        ],
      },
      error: null,
      status: 200,
    }

    renderPage()

    fireEvent.click((await screen.findAllByLabelText('Add a champion to Main'))[0]!)
    const search = await screen.findByPlaceholderText('Search a champion…')
    fireEvent.change(search, { target: { value: 'a' } })

    const annie = screen.getByText('Annie').closest('button')!
    expect(annie.hasAttribute('disabled')).toBe(true)
    expect(annie.hasAttribute('title')).toBe(false)
    expect(screen.getAllByText('Already in this list').length).toBeGreaterThan(0)
  })

  test('arrow keys move through the picker and Enter adds the highlighted champion', async () => {
    apiState.champions = {
      data: {
        patch: '16.23.1',
        previousPatch: null,
        patchPublishedAt: null,
        fetchedAt: null,
        state: 'current',
        champions: [
          {
            championId: 103,
            name: 'Ahri',
            slug: 'ahri',
            iconUrl: 'https://cdn/103.png',
            positions: [],
            roles: [],
          },
          {
            championId: 84,
            name: 'Akali',
            slug: 'akali',
            iconUrl: 'https://cdn/84.png',
            positions: [],
            roles: [],
          },
        ],
      },
      error: null,
      status: 200,
    }

    renderPage()

    fireEvent.click((await screen.findAllByLabelText('Add a champion to Main'))[0]!)
    const search = await screen.findByPlaceholderText('Search a champion…')
    fireEvent.change(search, { target: { value: 'a' } })

    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(screen.getByText('Ahri').closest('button')?.getAttribute('data-active')).toBe('true')

    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(screen.getByText('Akali').closest('button')?.getAttribute('data-active')).toBe('true')

    fireEvent.keyDown(search, { key: 'Enter' })

    await waitFor(() =>
      expect(apiState.sentPool).toEqual({
        version: 3,
        lists: { ...emptyPoolLists(), main: [1, 2, 84] },
      }),
    )
    await waitFor(() => expect(screen.queryByPlaceholderText('Search a champion…')).toBeNull())
  })

  test('the chip actions open at the pointer and close when it leaves', async () => {
    renderPage()
    await waitFor(() => expect(sortableChips()).toHaveLength(2))

    fireEvent.contextMenu(sortableChips()[0]!, { clientX: 120, clientY: 80 })

    // the panel is placed from the event's own coordinates — the bug was that it rendered at the
    // page's top-left because it had no measurable anchor
    const menu = await screen.findByRole('menu')
    expect(menu.style.left).toBe('120px')
    expect(menu.style.top).toBe('80px')

    // leaving does not close it on the spot: there is a 0.2 s window to come back into
    fireEvent.mouseLeave(menu)
    expect(screen.queryByRole('menu')).toBeTruthy()

    // ...and it does leave once the window has passed, without a click somewhere else. The close
    // comes from a timer, so it is flushed inside `act` — polling with `waitFor` cannot see a
    // pending timer-driven update in this harness.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
    })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  test('coming back into the panel within the window keeps it open', async () => {
    renderPage()
    await waitFor(() => expect(sortableChips()).toHaveLength(2))

    fireEvent.contextMenu(sortableChips()[0]!)
    const menu = await screen.findByRole('menu')

    fireEvent.mouseLeave(menu)
    fireEvent.mouseEnter(menu)

    // wait past the grace window: an uncancelled timer would have closed the panel by now
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.queryByRole('menu')).toBeTruthy()

    // no leaked open panel for the next test
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  test('Escape also closes the chip actions', async () => {
    renderPage()
    await waitFor(() => expect(sortableChips()).toHaveLength(2))

    fireEvent.contextMenu(sortableChips()[0]!)
    expect(await screen.findByRole('menu')).toBeTruthy()

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  test('tapping a chip on touch opens its actions', async () => {
    renderPage()
    await waitFor(() => expect(sortableChips()).toHaveLength(2))

    const chip = sortableChips()[0]!
    fireEvent.pointerDown(chip, { pointerType: 'touch', clientX: 20, clientY: 30 })
    fireEvent.pointerUp(chip, { pointerType: 'touch', clientX: 21, clientY: 31 })

    expect(await screen.findByRole('menu')).toBeTruthy()
  })

  test('Shift+F10 focuses the actions, arrows move through them, and Escape returns to the chip', async () => {
    renderPage()
    await waitFor(() => expect(sortableChips()).toHaveLength(2))

    const chip = sortableChips()[0]!
    chip.focus()
    fireEvent.keyDown(chip, { key: 'F10', shiftKey: true })

    // Move up is disabled on the first chip, so focus lands on Move down
    await waitFor(() => expect(document.activeElement?.textContent).toContain('Move down'))

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toContain('Move to Situational')

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement?.textContent).toContain('Move down')

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(document.activeElement).toBe(chip)
  })

  test('a menu move is written immediately, with the version that was read', async () => {
    renderPage()

    await waitFor(() => expect(sortableChips()).toHaveLength(2))
    openChipMenu()
    fireEvent.click(await screen.findByText('Move down'))

    await waitFor(() =>
      expect(apiState.sentPool).toEqual({
        version: 3,
        lists: { ...emptyPoolLists(), main: [2, 1] },
      }),
    )
  })

  test('a stale version drops the draft instead of overwriting', async () => {
    apiState.poolSave = {
      data: null,
      error: { value: { reason: 'stale', version: 9 } },
      status: 409,
    }

    renderPage()

    await waitFor(() => expect(sortableChips()).toHaveLength(2))
    const readsBefore = apiState.calls.poolsGet
    openChipMenu()
    // the move autosaves, so the 409 arrives without anyone pressing anything
    fireEvent.click(await screen.findByText('Move down'))

    // "showing the latest version" has to be true: the stored pool is read again, not just assumed
    await waitFor(() => expect(apiState.calls.poolsGet).toBeGreaterThan(readsBefore))

    // the user is told whose version won, rather than being left to notice a silent revert
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          color: 'yellow',
          message: expect.stringMatching(/another tab/i),
        }),
      ),
    )

    // and the draft is gone, so the chips are back in the stored order
    // the chip's accessible name is the champion (`role="img"`); the first two must be the stored
    // order again. `getAllByTitle` would double-count: the placeholder icon carries a title too.
    const order = screen
      .getAllByRole('img', { name: /^Champion #/ })
      .slice(0, 2)
      .map((chip) => chip.getAttribute('aria-label'))
    expect(order).toEqual(['Champion #1', 'Champion #2'])
  })
})
