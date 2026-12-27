import { describe, expect, test } from 'bun:test'
import {
  authErrorMessage,
  draftLogin,
  draftPasswordChange,
  draftPasswordSet,
  draftSignup,
  PASSWORD_MIN_LENGTH,
} from '../../../src/lib/auth/form.ts'

describe('draftLogin', () => {
  test('trims the email and keeps a non-empty password as typed', () => {
    expect(draftLogin({ email: '  player@example.com  ', password: ' secret ' })).toEqual({
      ok: true,
      body: { email: 'player@example.com', password: ' secret ' },
    })
  })

  test('refuses a missing or malformed email', () => {
    expect(draftLogin({ email: '  ', password: 'secret' }).ok).toBe(false)
    expect(draftLogin({ email: 'not-an-email', password: 'secret' }).ok).toBe(false)
  })

  test('refuses an empty password', () => {
    expect(draftLogin({ email: 'player@example.com', password: '' }).ok).toBe(false)
  })
})

describe('draftSignup', () => {
  const valid = {
    email: 'new@example.com',
    name: '  New Player  ',
    password: 'long enough password',
  }

  test('normalises email and display name', () => {
    expect(draftSignup(valid)).toEqual({
      ok: true,
      body: { email: 'new@example.com', name: 'New Player', password: 'long enough password' },
    })
  })

  test('applies the shared display-name rule', () => {
    expect(draftSignup({ ...valid, name: '   ' }).ok).toBe(false)
    expect(draftSignup({ ...valid, name: 'x'.repeat(41) }).ok).toBe(false)
  })

  test('enforces the password length bounds', () => {
    expect(draftSignup({ ...valid, password: 'x'.repeat(PASSWORD_MIN_LENGTH - 1) }).ok).toBe(false)
    expect(draftSignup({ ...valid, password: 'x'.repeat(PASSWORD_MIN_LENGTH) }).ok).toBe(true)
    expect(draftSignup({ ...valid, password: 'x'.repeat(129) }).ok).toBe(false)
  })

  test('refuses a malformed email', () => {
    expect(draftSignup({ ...valid, email: 'nope' }).ok).toBe(false)
  })
})

describe('authErrorMessage', () => {
  test('names the duplicate email explicitly', () => {
    expect(authErrorMessage('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')).toContain(
      'already registered',
    )
  })

  test('maps wrong credentials and password rules', () => {
    expect(authErrorMessage('INVALID_EMAIL_OR_PASSWORD')).toBe('Email or password is incorrect.')
    expect(authErrorMessage('INVALID_PASSWORD')).toBe('Current password is incorrect.')
    expect(authErrorMessage('PASSWORD_TOO_SHORT')).toContain(String(PASSWORD_MIN_LENGTH))
  })

  test('maps a refused Discord link to the password path, in either case', () => {
    expect(authErrorMessage('ACCOUNT_NOT_LINKED')).toContain('sign in with email and password')
    expect(authErrorMessage('account_not_linked')).toContain('sign in with email and password')
  })

  test('unknown or missing codes fall back to the given default', () => {
    expect(authErrorMessage('SOMETHING_NEW')).toBe('Something went wrong. Try again.')
    expect(authErrorMessage(undefined, 'Login failed')).toBe('Login failed')
  })
})

describe('password drafts', () => {
  test('setting a password takes only the new one and applies the bounds', () => {
    expect(draftPasswordSet({ newPassword: 'long enough password' })).toEqual({
      ok: true,
      body: { newPassword: 'long enough password' },
    })
    expect(draftPasswordSet({ newPassword: 'short' }).ok).toBe(false)
  })

  test('changing a password requires the current one and a valid new one', () => {
    expect(
      draftPasswordChange({ currentPassword: 'old password', newPassword: 'long enough password' }),
    ).toEqual({
      ok: true,
      body: { currentPassword: 'old password', newPassword: 'long enough password' },
    })
    expect(
      draftPasswordChange({ currentPassword: '', newPassword: 'long enough password' }).ok,
    ).toBe(false)
    expect(draftPasswordChange({ currentPassword: 'old password', newPassword: 'short' }).ok).toBe(
      false,
    )
  })
})
