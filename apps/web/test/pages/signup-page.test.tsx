import { beforeEach, describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'
import { authState, installAuthMock, resetAuthState } from '../auth-mock.ts'

installApiMock()
installAuthMock()

const { SignupPage } = await import('../../src/pages/SignupPage.tsx')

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
            <Route path="/signup" element={<SignupPage />} />
            <Route
              path="/join/:code"
              element={
                <div>
                  Join page
                  <LocationProbe />
                </div>
              }
            />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
}

async function submitSignup(email: string, name: string, password: string) {
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: name } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
}

beforeEach(() => {
  resetApiState()
  resetAuthState()
  cleanup()
})

describe('signup page', () => {
  test('submits the normalised fields and lands on the root after success', async () => {
    renderAt('/signup')
    await submitSignup('  new-player@example.test  ', '  New Player  ', 'long enough password')

    await screen.findByTestId('location')
    expect(screen.getByTestId('location').textContent).toBe('/')
    expect(authState.sentSignUps).toEqual([
      {
        email: 'new-player@example.test',
        name: 'New Player',
        password: 'long enough password',
      },
    ])
  })

  test('shows the duplicate-email message and does not navigate', async () => {
    authState.signUpFailure = { code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' }
    renderAt('/signup')
    await submitSignup('new-player@example.test', 'Player', 'long enough password')

    expect(await screen.findByText(/already registered/)).toBeDefined()
    expect(authState.sentSignUps).toHaveLength(1)
    expect(screen.queryByTestId('location')).toBeNull()
  })

  test('refuses a short password before any request is sent', async () => {
    renderAt('/signup')
    await submitSignup('new-player@example.test', 'Player', 'short')

    expect(await screen.findByText('Password must be at least 8 characters.')).toBeDefined()
    expect(authState.sentSignUps).toHaveLength(0)
  })

  test('returns to the invite after signing up from ?next=', async () => {
    apiState.me = { data: null, error: { value: { message: 'Not signed in' } }, status: 401 }
    renderAt('/signup?next=/join/abc')
    await submitSignup('new-player@example.test', 'Player', 'long enough password')

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/join/abc'))
  })

  test('the password can be revealed to check for a typo', async () => {
    renderAt('/signup')
    const input = (await screen.findByLabelText('Password')) as HTMLInputElement
    expect(input.type).toBe('password')

    // Mantine toggles on mousedown so the input keeps focus.
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Toggle password visibility' }))

    expect(input.type).toBe('text')
  })

  test('carries ?next= into the sign-in link and ignores an unsafe next', async () => {
    renderAt('/signup?next=//evil.example')
    const signInLink = await screen.findByRole('link', { name: 'Sign in' })
    expect(signInLink.getAttribute('href')).toBe('/login')

    cleanup()
    renderAt('/signup?next=/join/abc')
    expect((await screen.findByRole('link', { name: 'Sign in' })).getAttribute('href')).toBe(
      '/login?next=%2Fjoin%2Fabc',
    )
  })
})
