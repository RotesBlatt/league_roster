import { DISPLAY_NAME_MAX, normalizeDisplayName } from '@lol/shared'

/**
 * Everything the email/password forms decide, kept out of the components so it can be tested
 * without a DOM. The API stays authoritative; these checks only save a round trip.
 */

/** Mirrors better-auth's `emailAndPassword` default bounds. */
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128

export type Drafted<T> = { ok: true; body: T } | { ok: false; message: string }

const asString = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Loose on purpose: the API's validator is the real judge of an address. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function draftEmail(raw: unknown): { ok: true; email: string } | { ok: false; message: string } {
  const email = asString(raw).trim()
  if (!EMAIL_PATTERN.test(email)) return { ok: false, message: 'Enter a valid email address.' }
  return { ok: true, email }
}

export type LoginBody = { email: string; password: string }

export function draftLogin(input: { email?: unknown; password?: unknown }): Drafted<LoginBody> {
  const email = draftEmail(input.email)
  if (!email.ok) return email

  const password = asString(input.password)
  if (password.length === 0) return { ok: false, message: 'Enter your password.' }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, message: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.` }
  }

  return { ok: true, body: { email: email.email, password } }
}

function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`
  }
  return null
}

export type SignupBody = { email: string; name: string; password: string }

export function draftSignup(input: {
  email?: unknown
  name?: unknown
  password?: unknown
}): Drafted<SignupBody> {
  const email = draftEmail(input.email)
  if (!email.ok) return email

  const name = normalizeDisplayName(asString(input.name))
  if (name === null) {
    return { ok: false, message: `Display name must be 1 to ${DISPLAY_NAME_MAX} characters.` }
  }

  const password = asString(input.password)
  const problem = passwordProblem(password)
  if (problem) return { ok: false, message: problem }

  return { ok: true, body: { email: email.email, name, password } }
}

export type PasswordSetBody = { newPassword: string }
export type PasswordChangeBody = { currentPassword: string; newPassword: string }

/** First password for a Discord-only user: only the new one is sent. */
export function draftPasswordSet(input: { newPassword?: unknown }): Drafted<PasswordSetBody> {
  const newPassword = asString(input.newPassword)
  const problem = passwordProblem(newPassword)
  if (problem) return { ok: false, message: problem }
  return { ok: true, body: { newPassword } }
}

/** Password change: the current one proves the session's owner, the new one follows the bounds. */
export function draftPasswordChange(input: {
  currentPassword?: unknown
  newPassword?: unknown
}): Drafted<PasswordChangeBody> {
  const currentPassword = asString(input.currentPassword)
  if (currentPassword.length === 0) return { ok: false, message: 'Enter your current password.' }

  const newPassword = asString(input.newPassword)
  const problem = passwordProblem(newPassword)
  if (problem) return { ok: false, message: problem }

  return { ok: true, body: { currentPassword, newPassword } }
}

/** better-auth error codes → what the form shows. Unknown codes fall back to `fallback`. */
const AUTH_MESSAGES: Record<string, string> = {
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    'This email is already registered. Sign in with Discord and set a password from your profile.',
  USER_ALREADY_EXISTS:
    'This email is already registered. Sign in with Discord and set a password from your profile.',
  INVALID_EMAIL_OR_PASSWORD: 'Email or password is incorrect.',
  INVALID_PASSWORD: 'Current password is incorrect.',
  INVALID_EMAIL: 'Enter a valid email address.',
  PASSWORD_TOO_SHORT: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
  PASSWORD_TOO_LONG: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
  INVALID_DISPLAY_NAME: `Display name must be 1 to ${DISPLAY_NAME_MAX} characters.`,
  ACCOUNT_NOT_LINKED: 'This email is already registered — sign in with email and password instead.',
}

export function authErrorMessage(
  code: string | null | undefined,
  fallback = 'Something went wrong. Try again.',
): string {
  // better-auth answers codes in UPPER_SNAKE everywhere except the OAuth redirect URL, which
  // carries the lower-case form (`account_not_linked`). One lookup accepts both.
  const key = code?.toUpperCase()
  return (key && AUTH_MESSAGES[key]) || fallback
}
