import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import type { Me, PlannerDto, PlannerWeekDto, RosterEntryDto } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * ui-rework.md §5.1/§9.1: below the `md` breakpoint the planner is a day view — one day at a time,
 * day tabs plus a prev/next pager, opening on the team's today. Same harness as admin-mobile.test.tsx:
 * `matchMedia` stubs mobile so `useIsMobile` is true.
 *
 * The day head and the day tab carry the same word ("Wed"), so the grid's day columns are read from
 * inside the grid's `role="group"` and the tabs from the whole document.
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

const { WeekPlannerPage } = await import('../../src/pages/WeekPlannerPage.tsx')

afterAll(() => {
  window.matchMedia = realMatchMedia
})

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

const roster: RosterEntryDto[] = ['Anna', 'Ben', 'Cem'].map((displayName, index) => ({
  id: `e${index}`,
  userId: index === 0 ? 'me' : `u${index + 1}`,
  displayName,
  role: null,
  note: null,
  isActive: true,
  account: null,
}))

const week = (overrides: Partial<PlannerWeekDto> = {}): PlannerWeekDto => ({
  startsOn: '2026-11-23',
  unlocked: false,
  noPractice: false,
  answered: ['me'],
  unanswered: ['u2', 'u3'],
  availability: [{ userId: 'me', dayOfWeek: 1, startMinute: 1200, endMinute: 1380 }],
  days: Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    windows:
      dayOfWeek === 1 ? [{ start: 1200, end: 1380, count: 4, users: [], missing: ['u3'] }] : [],
  })),
  ...overrides,
})

const planner = (first: PlannerWeekDto): PlannerDto => ({
  timezone: 'Europe/Berlin',
  // Wednesday, so the day view must open on Wednesday (index 2), not Monday
  today: '2026-11-25',
  windowStart: '2026-11-23',
  historyStart: '2026-10-19',
  roster: ['me', 'u2', 'u3'],
  weeks: [first],
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/t/alpha/planner']}>
          <Routes>
            <Route path="/t/:slug/planner" element={<WeekPlannerPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

/** The painted grid's frame — the day heads live inside it, the day tabs do not. */
const paintedGrid = () => screen.findByRole('group', { name: 'Your availability' })

beforeEach(() => {
  resetApiState()
  apiState.me = { data: me, error: null, status: 200 }
  apiState.rosterList = { data: roster, error: null, status: 200 }
  apiState.plannerTemplate = { data: { days: [] }, error: null, status: 200 }
  apiState.planner = { data: planner(week()), error: null, status: 200 }
})

describe('the planner day view (below md)', () => {
  test('opens on the team today and draws one day, not the whole week', async () => {
    renderPage()

    const grid = await paintedGrid()
    // today is Wed 25 Nov 2026, so Wednesday is the column on screen and the week edges are not
    expect(within(grid).getByText('Wed')).toBeTruthy()
    expect(within(grid).queryByText('Mon')).toBeNull()
    expect(within(grid).queryByText('Sun')).toBeNull()
  })

  test('the day tabs switch which day is on screen', async () => {
    renderPage()
    await paintedGrid()

    fireEvent.click(screen.getByRole('button', { name: 'Fri' }))

    const grid = await paintedGrid()
    expect(within(grid).getByText('Fri')).toBeTruthy()
    expect(within(grid).queryByText('Wed')).toBeNull()
  })

  test('prev and next move to the adjacent day', async () => {
    renderPage()
    await paintedGrid()

    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    let grid = await paintedGrid()
    expect(within(grid).getByText('Thu')).toBeTruthy()
    expect(within(grid).queryByText('Wed')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    grid = await paintedGrid()
    expect(within(grid).getByText('Wed')).toBeTruthy()
  })

  test('tapping the day already on screen keeps it on screen', async () => {
    renderPage()
    await paintedGrid()

    // today is Wednesday, so Wed is the active tab; tapping it must not move the view
    fireEvent.click(screen.getByRole('button', { name: 'Wed' }))

    const grid = await paintedGrid()
    expect(within(grid).getByText('Wed')).toBeTruthy()
    expect(within(grid).queryByText('Mon')).toBeNull()
  })

  test('the playable view is a day view too below md', async () => {
    renderPage()
    await paintedGrid()

    fireEvent.click(screen.getByRole('button', { name: 'Team view' }))

    const grid = await screen.findByRole('group', { name: 'Everyone’s availability' })
    expect(within(grid).getByText('Wed')).toBeTruthy()
    expect(within(grid).queryByText('Mon')).toBeNull()
    expect(within(grid).queryByText('Sun')).toBeNull()
  })
})
