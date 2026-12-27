import { beforeEach, describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The auth entry pages (ui-rework.md slice 5f): login, join and new-team are single-card surfaces,
 * so they sit in the 40rem narrow column and spend one filled primary action each.
 */
installApiMock()

const { LoginPage } = await import('../../src/pages/LoginPage.tsx')
const { NewTeamPage } = await import('../../src/pages/NewTeamPage.tsx')
const { JoinPage } = await import('../../src/pages/JoinPage.tsx')

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/new-team" element={<NewTeamPage />} />
            <Route path="/join/:code" element={<JoinPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

const primaryButtons = (container: HTMLElement) =>
  [...container.querySelectorAll('button')].filter(
    (button) => button.getAttribute('data-variant') === 'primary',
  )

const narrowColumn = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[style*="max-width"]')].find(
    (node) => node.style.maxWidth === '40rem',
  )

beforeEach(() => {
  resetApiState()
  apiState.me = { data: null, error: null, status: 200 }
})

describe('auth entry pages', () => {
  test('login sits in the narrow column with Sign in as the one primary action', async () => {
    const { container } = renderAt('/login')

    expect(await screen.findByText('Continue with Discord')).toBeDefined()
    expect(narrowColumn(container)?.textContent).toContain('League Roster')

    const primary = primaryButtons(container)
    expect(primary).toHaveLength(1)
    expect(primary[0]?.textContent).toContain('Sign in')
    expect(
      screen.getByRole('button', { name: 'Continue with Discord' }).getAttribute('data-variant'),
    ).toBe('ghost')
  })

  test('new-team sits in the narrow column with Create team as the one primary action', async () => {
    const { container } = renderAt('/new-team')

    expect(await screen.findByText('Create team')).toBeDefined()
    expect(narrowColumn(container)?.textContent).toContain('Create your team')
    expect(container.querySelector('[class*="mantine-Card"]')).toBeNull()

    const primary = primaryButtons(container)
    expect(primary).toHaveLength(1)
    expect(primary[0]?.textContent).toContain('Create team')
    expect(screen.getByRole('button', { name: 'Log out' }).getAttribute('data-variant')).toBe(
      'ghost',
    )
  })

  test('an invited signed-out visitor gets the narrow card too', async () => {
    apiState.me = { data: null, error: { value: { message: 'Not signed in' } }, status: 401 }
    const { container } = renderAt('/join/abc')

    expect(await screen.findByText('You have been invited')).toBeDefined()
    expect(narrowColumn(container)?.textContent).toContain('You have been invited')
  })

  test('login and join sit on the console panel under the League Roster wordmark', async () => {
    const login = renderAt('/login')
    expect(await screen.findByText('Continue with Discord')).toBeDefined()
    expect(login.container.textContent).toContain('League Roster')
    expect(login.container.querySelector('[class*="mantine-Card"]')).toBeNull()
    login.unmount()

    apiState.me = { data: null, error: { value: { message: 'Not signed in' } }, status: 401 }
    const join = renderAt('/join/abc')
    expect(await screen.findByText('You have been invited')).toBeDefined()
    expect(join.container.textContent).toContain('League Roster')
    expect(join.container.querySelector('[class*="mantine-Card"]')).toBeNull()
  })

  test('every join state spends the one primary action as the console primary', async () => {
    apiState.me = {
      data: {
        id: 'u1',
        name: 'Julius',
        email: '[EMAIL]',
        image: null,
        teamId: 't1',
        teamSlug: 'alpha',
        role: 'member',
        status: 'active',
      },
      error: null,
      status: 200,
    }
    const { container } = renderAt('/join/abc')

    expect(await screen.findByText('Already on the team')).toBeDefined()
    expect(primaryButtons(container)).toHaveLength(1)
    expect(primaryButtons(container)[0]?.textContent).toContain('Go to roster')
  })
})
