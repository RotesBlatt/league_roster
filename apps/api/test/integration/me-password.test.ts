import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { user } from '../../src/db/schema.ts'
import {
  cookieFrom,
  createSessionCookie,
  createTestApp,
  createTestContext,
  createUser,
  type TestContext,
  type TestServer,
} from './helpers.ts'

/**
 * `/api/me/password` is the one seam the web uses for credentials: better-auth's `setPassword`
 * has no HTTP route and `changePassword` needs a current password, so the API decides which one
 * a request means. These tests drive the route over HTTP with a real session cookie.
 */
let ctx: TestContext
let server: TestServer

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx)
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('GET /api/me/password', () => {
  test('answers 401 without a session', async () => {
    const res = await server.call('/api/me/password')
    expect(res.status).toBe(401)
  })

  test('a Discord-only user has no password', async () => {
    const userId = await createUser(ctx, { discordId: 'discord-read' })
    const cookie = await createSessionCookie(ctx, userId)

    const res = await server.call('/api/me/password', { cookie })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ hasPassword: false })
  })
})

describe('POST /api/me/password: set', () => {
  test('answers 401 without a session', async () => {
    const res = await server.call('/api/me/password', {
      method: 'POST',
      body: { newPassword: 'new password here' },
    })
    expect(res.status).toBe(401)
  })

  test('a Discord-only user sets a password and can then sign in with it', async () => {
    const userId = await createUser(ctx, { name: 'Discord user', discordId: 'discord-set' })
    const [row] = await ctx.db.select().from(user).where(eq(user.id, userId))
    const cookie = await createSessionCookie(ctx, userId)

    const res = await server.call('/api/me/password', {
      method: 'POST',
      cookie,
      body: { newPassword: 'new password here' },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ hasPassword: true })

    const read = await server.call('/api/me/password', { cookie })
    expect(await read.json()).toEqual({ hasPassword: true })

    const signIn = await server.call('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email: row!.email, password: 'new password here' },
    })
    expect(signIn.status).toBe(200)
  })

  test('refuses to replace an existing password without the current one', async () => {
    const signUp = await server.call('/api/auth/sign-up/email', {
      method: 'POST',
      body: {
        email: 'existing-password@example.test',
        name: 'Existing',
        password: 'the first password',
      },
    })
    expect(signUp.status).toBe(200)

    const res = await server.call('/api/me/password', {
      method: 'POST',
      cookie: cookieFrom(signUp),
      body: { newPassword: 'the second password' },
    })

    expect(res.status).toBe(422)
    expect(((await res.json()) as { code?: string }).code).toBe('CURRENT_PASSWORD_REQUIRED')
  })

  test('a password shorter than better-auth allows is refused with its code', async () => {
    const userId = await createUser(ctx, { discordId: 'discord-short' })
    const cookie = await createSessionCookie(ctx, userId)

    const res = await server.call('/api/me/password', {
      method: 'POST',
      cookie,
      body: { newPassword: 'short' },
    })

    expect(res.status).toBe(400)
    expect(((await res.json()) as { code?: string }).code).toBe('PASSWORD_TOO_SHORT')
  })
})

describe('POST /api/me/password: change', () => {
  test('verifies the current password and revokes other sessions', async () => {
    const email = 'changer@example.test'
    const signUp = await server.call('/api/auth/sign-up/email', {
      method: 'POST',
      body: { email, name: 'Changer', password: 'the first password' },
    })
    expect(signUp.status).toBe(200)
    const firstSession = cookieFrom(signUp)

    const second = await server.call('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email, password: 'the first password' },
    })
    expect(second.status).toBe(200)
    const secondSession = cookieFrom(second)

    const changed = await server.call('/api/me/password', {
      method: 'POST',
      cookie: firstSession,
      body: { currentPassword: 'the first password', newPassword: 'the second password' },
    })
    expect(changed.status).toBe(200)
    expect(await changed.json()).toEqual({ hasPassword: true })

    // the replacing session cookie keeps this browser signed in
    const currentSession = cookieFrom(changed)
    expect((await server.call('/api/me', { cookie: currentSession })).status).toBe(200)
    // the other device is signed out
    expect((await server.call('/api/me', { cookie: secondSession })).status).toBe(401)
    // the old password no longer works; the new one does
    const oldSignIn = await server.call('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email, password: 'the first password' },
    })
    expect(oldSignIn.status).toBe(401)
    const newSignIn = await server.call('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email, password: 'the second password' },
    })
    expect(newSignIn.status).toBe(200)
  })

  test('a wrong current password is refused and leaves the password alone', async () => {
    const email = 'wrong-password@example.test'
    const signUp = await server.call('/api/auth/sign-up/email', {
      method: 'POST',
      body: { email, name: 'Wrong', password: 'the first password' },
    })
    const cookie = cookieFrom(signUp)

    const res = await server.call('/api/me/password', {
      method: 'POST',
      cookie,
      body: { currentPassword: 'not the password', newPassword: 'the second password' },
    })

    expect(res.status).toBe(400)
    expect(((await res.json()) as { code?: string }).code).toBe('INVALID_PASSWORD')
    const stillWorks = await server.call('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email, password: 'the first password' },
    })
    expect(stillWorks.status).toBe(200)
  })
})
