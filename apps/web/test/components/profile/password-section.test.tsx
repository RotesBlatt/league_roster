import { beforeEach, describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { apiState, installApiMock, resetApiState } from '../../api-mock.ts'

installApiMock()

const { PasswordSection } = await import('../../../src/components/profile/PasswordSection.tsx')

function renderSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <PasswordSection />
      </QueryClientProvider>
    </MantineProvider>,
  )
}

beforeEach(() => {
  resetApiState()
  cleanup()
})

describe('password section', () => {
  test('a Discord-only user sees Set password, which sends only the new password', async () => {
    apiState.password = { data: { hasPassword: false }, error: null, status: 200 }
    renderSection()

    expect(await screen.findByLabelText('New password')).toBeDefined()
    expect(screen.queryByLabelText('Current password')).toBeNull()

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'long enough password' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))

    await waitFor(() =>
      expect(apiState.sentPassword).toEqual({ newPassword: 'long enough password' }),
    )
    expect(
      await screen.findByText('Password saved. You can now sign in with email and password.'),
    ).toBeDefined()
  })

  test('a user with a password sees Change password and sends both fields', async () => {
    apiState.password = { data: { hasPassword: true }, error: null, status: 200 }
    renderSection()

    fireEvent.change(await screen.findByLabelText('Current password'), {
      target: { value: 'old password' },
    })
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'new password here' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    await waitFor(() =>
      expect(apiState.sentPassword).toEqual({
        currentPassword: 'old password',
        newPassword: 'new password here',
      }),
    )
    expect(await screen.findByText('Password updated.')).toBeDefined()
  })

  test('a refused change maps the server code to a clear message', async () => {
    apiState.password = { data: { hasPassword: true }, error: null, status: 200 }
    apiState.passwordSet = {
      data: null,
      error: { value: { code: 'INVALID_PASSWORD', message: 'Invalid password' } },
      status: 400,
    }
    renderSection()

    fireEvent.change(await screen.findByLabelText('Current password'), {
      target: { value: 'wrong password' },
    })
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'new password here' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    expect(await screen.findByText('Current password is incorrect.')).toBeDefined()
  })

  test('a short new password is refused before any request is sent', async () => {
    apiState.password = { data: { hasPassword: false }, error: null, status: 200 }
    renderSection()

    fireEvent.change(await screen.findByLabelText('New password'), {
      target: { value: 'short' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))

    expect(await screen.findByText('Password must be at least 8 characters.')).toBeDefined()
    expect(apiState.sentPassword).toBeUndefined()
  })
})
