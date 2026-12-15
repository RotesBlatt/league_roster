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
  [...container.querySelectorAll('button')].filter((button) => {
    const variant = button.getAttribute('data-variant')
    return variant === null || variant === 'filled'
  })

const narrowColumn = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[style*="max-width"]')].find(
    (node) => node.style.maxWidth === '40rem',
  )

beforeEach(() => {
  resetApiState()
  apiState.me = { data: null, error: null, status: 200 }
})

describe('auth entry pages', () => {
  test('login sits in the narrow column with Discord as the one primary action', async () => {
    const { container } = renderAt('/login')

    expect(await screen.findByText('Continue with Discord')).toBeDefined()
    expect(narrowColumn(container)?.textContent).toContain('Team')

    expect(primaryButtons(container)).toHaveLength(1)
  })

  test('new-team sits in the narrow column with Create team as the one primary action', async () => {
    const { container } = renderAt('/new-team')

    expect(await screen.findByText('Create team')).toBeDefined()
    expect(narrowColumn(container)?.textContent).toContain('Create your team')

    const primary = primaryButtons(container)
    expect(primary).toHaveLength(1)
    expect(primary[0]?.textContent).toContain('Create team')
  })

  test('an invited signed-out visitor gets the narrow card too', async () => {
    apiState.me = { data: null, error: { value: { message: 'Not signed in' } }, status: 401 }
    const { container } = renderAt('/join/abc')

    expect(await screen.findByText('You have been invited')).toBeDefined()
    expect(narrowColumn(container)?.textContent).toContain('You have been invited')
  })
})
