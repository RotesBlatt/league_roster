import { createAuthClient } from 'better-auth/react'

/** Talks to /api/auth/* on the same origin. */
export const authClient = createAuthClient()

/** What better-auth answers with when a credential call fails. */
export type AuthFailure = { code?: string; message?: string }

export function signInWithDiscord(callbackURL: string) {
  return authClient.signIn.social({ provider: 'discord', callbackURL })
}

/** Email/password sign-in. `null` means it worked; otherwise the failure to map to a message. */
export async function signInWithEmail(input: {
  email: string
  password: string
}): Promise<AuthFailure | null> {
  const { error } = await authClient.signIn.email(input)
  return error ? { code: error.code, message: error.message } : null
}

/** Email/password sign-up, which also creates the session. */
export async function signUpWithEmail(input: {
  email: string
  name: string
  password: string
}): Promise<AuthFailure | null> {
  const { error } = await authClient.signUp.email(input)
  return error ? { code: error.code, message: error.message } : null
}

export function signOut() {
  return authClient.signOut()
}
