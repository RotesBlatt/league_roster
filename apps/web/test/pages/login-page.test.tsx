import { beforeEach, describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'
import { authState, installAuthMock, resetAuthState } from '../auth-mock.ts'

installApiMock()
installAuthMock()

const { LoginPage } = await import('../../src/pages/LoginPage.tsx')

/** Shows where the router actually is, so a redirect is observable. */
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
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/join/:code"
              element={
                <div>
                  Join page
                  <LocationProbe />
                </div>
              }
            />
            <Route path="/signup" element={<div>Signup page</div>} />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

async function submitLogin(email: string, password: string) {
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

beforeEach(() => {
  resetApiState()
  resetAuthState()
  cleanup()
})

describe('login page email form', () => {
  test('submits email and password and lands on the root after success', async () => {
    renderAt('/login')
    await submitLogin('  player@example.com  ', 'correct password')

    await screen.findByTestId('location')
    expect(screen.getByTestId('location').textContent).toBe('/')
    expect(authState.sentSignIns).toEqual([
      { email: 'player@example.com', password: 'correct password' },
    ])
  })

  test('a failed sign-in shows the mapped message and does not navigate', async () => {
    authState.signInFailure = { code: 'INVALID_EMAIL_OR_PASSWORD' }
    renderAt('/login')
    await submitLogin('player@example.com', 'wrong password')

    expect(await screen.findByText('Email or password is incorrect.')).toBeDefined()
    expect(authState.sentSignIns).toHaveLength(1)
    expect(screen.queryByTestId('location')).toBeNull()
  })

  test('invalid input is refused before any request is sent', async () => {
    renderAt('/login')
    await submitLogin('not-an-email', 'whatever')

    expect(await screen.findByText('Enter a valid email address.')).toBeDefined()
    expect(authState.sentSignIns).toHaveLength(0)
  })

  test('?error=account_not_linked explains that the email belongs to a password account', async () => {
    renderAt('/login?error=account_not_linked')

    expect(
      await screen.findByText(
        'This email is already registered — sign in with email and password instead.',
      ),
    ).toBeDefined()
  })

  test('an unknown OAuth error code shows nothing', async () => {
    renderAt('/login?error=some_other_code')

    expect(await screen.findByText('Continue with Discord')).toBeDefined()
    expect(screen.queryByText('Something went wrong. Try again.')).toBeNull()
  })

  test('carries ?next= into the signup link and only follows it after a real sign-in', async () => {
    apiState.me = { data: null, error: { value: { message: 'Not signed in' } }, status: 401 }
    renderAt('/login?next=/join/abc')

    const signupLink = await screen.findByRole('link', { name: 'Create an account' })
    expect(signupLink.getAttribute('href')).toBe('/signup?next=%2Fjoin%2Fabc')
    expect(screen.queryByTestId('location')).toBeNull()

    authState.signInFailure = { code: 'INVALID_EMAIL_OR_PASSWORD' }
    await submitLogin('player@example.com', 'wrong password')
    expect(await screen.findByText('Email or password is incorrect.')).toBeDefined()
    expect(screen.queryByTestId('location')).toBeNull()

    authState.signInFailure = null
    await submitLogin('player@example.com', 'correct password')
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/join/abc'))
  })

  test('an unsafe next falls back to the root', async () => {
    renderAt('/login?next=//evil.example')
    await submitLogin('player@example.com', 'correct password')

    await screen.findByTestId('location')
    expect(screen.getByTestId('location').textContent).toBe('/')
  })

  test('shows the forgotten-password hint', async () => {
    renderAt('/login')
    expect(
      await screen.findByText(/Forgot your password\? Reset isn't available yet/),
    ).toBeDefined()
  })
})
