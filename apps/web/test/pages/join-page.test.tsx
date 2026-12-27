import { beforeEach, describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'
import { authState, installAuthMock, resetAuthState } from '../auth-mock.ts'

installApiMock()
installAuthMock()

const { JoinPage } = await import('../../src/pages/JoinPage.tsx')

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname + location.search}</div>
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/join/:code" element={<JoinPage />} />
            <Route path="/t/:slug/roster" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  resetAuthState()
  cleanup()
  apiState.me = { data: null, error: { value: { message: 'Not signed in' } }, status: 401 }
})

describe('join page sign-in options', () => {
  test('a signed-out invitee sees Discord and the email form, with Discord secondary', async () => {
    renderAt('/join/abc')

    expect(await screen.findByText('Continue with Discord')).toBeDefined()
    expect(screen.getByLabelText('Email')).toBeDefined()
    expect(screen.getByLabelText('Password')).toBeDefined()
    expect(
      screen.getByRole('button', { name: 'Continue with Discord' }).getAttribute('data-variant'),
    ).toBe('ghost')
  })

  test('signing up from the invite links back to the invite', async () => {
    renderAt('/join/abc')

    const signup = await screen.findByRole('link', { name: 'Create an account' })
    expect(signup.getAttribute('href')).toBe('/signup?next=%2Fjoin%2Fabc')
  })

  test('signing in with email claims the invite and lands on the roster', async () => {
    apiState.me = { data: null, error: { value: { message: 'Not signed in' } }, status: 401 }
    apiState.pending.me = false
    renderAt('/join/abc123')

    // the user who signs in is in no team yet, so the claim effect runs
    apiState.me = {
      data: {
        id: 'u1',
        name: 'Player',
        email: 'joiner@example.test',
        image: null,
        teamId: null,
        teamSlug: null,
        role: 'member',
        status: null,
      },
      error: null,
      status: 200,
    }
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'joiner@example.test' },
    })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long enough' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/t/alpha/roster'))
    expect(authState.sentSignIns).toHaveLength(1)
    expect(apiState.sentClaimCode).toBe('abc123')
  })
})
