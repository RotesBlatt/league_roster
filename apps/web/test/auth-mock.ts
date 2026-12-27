/**
 * One `auth-client` mock for every UI test, for the same reason as `api-mock.ts`: `mock.module` is
 * **process-wide** in bun, so a file that brings its own factory replaces the module for every file
 * that runs afterwards. That already bit us once — a mock exporting only `signOut` made
 * `LoginPage`'s import of `signInWithDiscord` fail in an unrelated test, as a `SyntaxError`.
 *
 * Keep the surface complete: whatever the real module exports, this exports too.
 */
import { mock } from 'bun:test'

export type AuthFailure = { code?: string; message?: string }

/** What the mocked email calls recorded, and what they should answer. Reset per test. */
export const authState: {
  signInFailure: AuthFailure | null
  signUpFailure: AuthFailure | null
  sentSignIns: { email: string; password: string }[]
  sentSignUps: { email: string; name: string; password: string }[]
} = {
  signInFailure: null,
  signUpFailure: null,
  sentSignIns: [],
  sentSignUps: [],
}

export function resetAuthState() {
  authState.signInFailure = null
  authState.signUpFailure = null
  authState.sentSignIns = []
  authState.sentSignUps = []
}

export function installAuthMock() {
  mock.module('../src/api/auth.ts', () => ({
    authClient: {},
    signInWithDiscord: async () => {},
    signInWithEmail: async (input: { email: string; password: string }) => {
      authState.sentSignIns.push(input)
      return authState.signInFailure
    },
    signUpWithEmail: async (input: { email: string; name: string; password: string }) => {
      authState.sentSignUps.push(input)
      return authState.signUpFailure
    },
    signOut: async () => {},
  }))
}
