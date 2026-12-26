import { afterAll, describe, expect, test } from 'bun:test'
import type { Me } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { installApiMock } from '../api-mock.ts'
import { installAuthMock } from '../auth-mock.ts'

/**
 * ui-rework.md §5.1: below the `md` breakpoint the nav is a declared mobile pattern — a burger
 * opening a Drawer — not the desktop tabs shrunk. happy-dom has no layout, so the test stubs
 * `matchMedia` to report mobile and proves the pattern exists and navigates; the visual check
 * (360/390 px) is the human checklist in the patch report.
 */

installApiMock()
installAuthMock()

// Mantine's useMediaQuery reads matchMedia in an effect; report every query as matching so the
// shell takes its mobile branch. bun test shares one process across files, so the stub is
// restored after this file — otherwise the desktop layout tests would also render mobile.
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

const { AppLayout } = await import('../../src/components/AppLayout.tsx')

afterAll(() => {
  window.matchMedia = realMatchMedia
})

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

function renderAt(pathname: string, who: Me = me) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return render(
    <MantineProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[pathname]}>
          <Routes>
            <Route path="/t/:slug" element={<AppLayout me={who} />}>
              <Route path="roster" element={<div>roster body</div>} />
              <Route path="pools" element={<div>pools body</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

describe('AppLayout mobile nav', () => {
  test('the burger is the nav trigger and the desktop tabs are not rendered', () => {
    renderAt('/t/bravo/roster')

    expect(screen.getByRole('button', { name: /open navigation/i })).toBeDefined()
    expect(screen.queryByRole('navigation', { name: /main/i })).toBeNull()
  })

  test('the bar keeps burger, team switcher and avatar; the drawer holds destinations only', async () => {
    renderAt('/t/bravo/roster')

    // the team switcher stays in the header on mobile (burger · team · profile)
    expect(screen.getByRole('button', { name: /bravo/ })).toBeDefined()
    // the visible name is hidden below xs, so the avatar trigger carries its own label
    expect(screen.getByRole('button', { name: 'Account menu for Julius' })).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: /open navigation/i }))
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).queryByRole('button', { name: /bravo/ })).toBeNull()
  })

  test('the drawer is only as wide as its content, with a margin', async () => {
    renderAt('/t/bravo/roster')

    fireEvent.click(screen.getByRole('button', { name: /open navigation/i }))
    const drawer = await screen.findByRole('dialog')

    // not the default ~75vw: the panel hugs the nav, bounded so it never overflows a phone
    expect(drawer.style.width).toBe('fit-content')
    expect(drawer.style.minWidth).toBe('200px')
    expect(drawer.style.maxWidth).toBe('85vw')
  })

  test('the burger opens a drawer holding every destination', async () => {
    renderAt('/t/bravo/roster')

    fireEvent.click(screen.getByRole('button', { name: /open navigation/i }))

    // Mantine's drawer transition mounts the dialog on the next animation frames
    const drawer = await screen.findByRole('dialog')
    expect(drawer.textContent).toContain('Roster')
    expect(drawer.textContent).toContain('Planner')
    expect(drawer.textContent).toContain('Pools')
    expect(drawer.textContent).toContain('Matches')
    expect(drawer.textContent).toContain('Stats')
    expect(drawer.textContent).toContain('Admin')
  })

  test('choosing a destination navigates and closes the drawer', async () => {
    renderAt('/t/bravo/roster')

    fireEvent.click(screen.getByRole('button', { name: /open navigation/i }))
    fireEvent.click(await screen.findByRole('link', { name: /Pools/ }))

    expect(await screen.findByText('pools body')).toBeDefined()
    // the drawer must not stay covering the page it navigated to
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('the drawer marks the current destination and only that one', async () => {
    renderAt('/t/bravo/pools')

    fireEvent.click(screen.getByRole('button', { name: /open navigation/i }))
    const drawer = await screen.findByRole('dialog')

    expect(within(drawer).getByRole('link', { name: /Pools/ }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(
      within(drawer)
        .getByRole('link', { name: /Roster/ })
        .getAttribute('aria-current'),
    ).toBeNull()
  })

  test('a member does not get Admin in the drawer', async () => {
    renderAt('/t/bravo/roster', { ...me, role: 'member' })

    fireEvent.click(screen.getByRole('button', { name: /open navigation/i }))

    const drawer = await screen.findByRole('dialog')
    expect(drawer.textContent).not.toContain('Admin')
  })
})
