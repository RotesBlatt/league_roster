import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Me } from '@lol/api/schema-types'
import { MantineProvider } from '@mantine/core'
import { getLocale, overwriteGetLocale, overwriteSetLocale, setLocale } from '@paraglide/runtime.js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { resetDirty, setDirty } from '../../src/lib/i18n/dirty-guard.ts'
import { installApiMock } from '../api-mock.ts'
import { installAuthMock } from '../auth-mock.ts'

/**
 * The language switcher (i18n.md §5, §8 slice 3): the account menu offers a Language submenu,
 * switching navigates the whole document, and unsaved planner work triggers a warning first.
 *
 * `setLocale`/`getLocale` are overwritten through Paraglide's own overwrite hooks instead of
 * `mock.module`: the overwrite is a function swap on the live binding, so it can be restored per
 * test and never leaks into the message-catalog tests that resolve through the real runtime.
 */

installApiMock()
installAuthMock()

const { AppLayout } = await import('../../src/components/AppLayout.tsx')

// Resolve the locale once up front: the first `getLocale()` call bootstraps the strategy stack
// and writes through `setLocale`, which must not land in the captured calls of a test.
getLocale()

const originalSetLocale = setLocale
const originalGetLocale = getLocale

const localeCalls: string[] = []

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

beforeEach(() => {
  localeCalls.length = 0
  // the current locale is pinned to `en` so the check mark and the switch target are deterministic
  overwriteGetLocale(() => 'en')
  overwriteSetLocale((next) => {
    localeCalls.push(next)
  })
})

afterEach(() => {
  overwriteSetLocale(originalSetLocale)
  overwriteGetLocale(originalGetLocale)
  resetDirty()
})

function renderAt(pathname: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[pathname]}>
          <Routes>
            <Route path="/t/:slug" element={<AppLayout me={me} />}>
              <Route path="roster" element={<div>roster body</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

/** Open the account menu and its Language submenu, then hand back the submenu items. */
async function openLanguageMenu() {
  fireEvent.click(screen.getByRole('button', { name: /Julius/ }))
  const language = await screen.findByRole('menuitem', { name: /Language/ })
  // the submenu's hover interaction listens for the native mouseenter on its target
  fireEvent.mouseEnter(language)
  return {
    english: await screen.findByRole('menuitem', { name: 'English' }),
    deutsch: screen.getByRole('menuitem', { name: 'Deutsch' }),
  }
}

describe('AppLayout language menu', () => {
  test('the account menu offers a Language submenu listing both locales', async () => {
    renderAt('/t/bravo/roster')

    const { english, deutsch } = await openLanguageMenu()

    expect(english).toBeDefined()
    expect(deutsch).toBeDefined()
  })

  test('the current locale is marked, the other one is not', async () => {
    renderAt('/t/bravo/roster')

    const { english, deutsch } = await openLanguageMenu()

    // the mark is a check icon; the unmarked item carries none
    expect(english.querySelector('svg')).not.toBeNull()
    expect(deutsch.querySelector('svg')).toBeNull()
  })

  test('selecting another locale switches straight away when nothing is dirty', async () => {
    renderAt('/t/bravo/roster')

    const { deutsch } = await openLanguageMenu()
    fireEvent.click(deutsch)

    expect(localeCalls).toEqual(['de'])
  })

  test('selecting the current locale does nothing', async () => {
    renderAt('/t/bravo/roster')

    const { english } = await openLanguageMenu()
    fireEvent.click(english)

    expect(localeCalls).toEqual([])
  })

  test('unsaved work shows a warning instead of switching', async () => {
    setDirty('planner-grid', true)
    renderAt('/t/bravo/roster')

    const { deutsch } = await openLanguageMenu()
    fireEvent.click(deutsch)

    expect(await screen.findByText(/not saved yet/)).toBeDefined()
    expect(localeCalls).toEqual([])
  })

  test('cancelling the warning keeps the current locale', async () => {
    setDirty('planner-grid', true)
    renderAt('/t/bravo/roster')

    const { deutsch } = await openLanguageMenu()
    fireEvent.click(deutsch)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))

    expect(localeCalls).toEqual([])
    expect(screen.queryByText(/not saved yet/)).toBeNull()
  })

  test('confirming the warning switches anyway', async () => {
    setDirty('planner-grid', true)
    renderAt('/t/bravo/roster')

    const { deutsch } = await openLanguageMenu()
    fireEvent.click(deutsch)
    fireEvent.click(await screen.findByRole('button', { name: 'Switch anyway' }))

    expect(localeCalls).toEqual(['de'])
  })

  test('the document lang attribute follows the current locale', async () => {
    renderAt('/t/bravo/roster')

    expect(document.documentElement.lang).toBe('en')
  })
})
