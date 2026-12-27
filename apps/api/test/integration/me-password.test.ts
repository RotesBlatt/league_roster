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
