import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { account, user } from '../../src/db/schema.ts'
import {
  createTestApp,
  createTestContext,
  createUser,
  type TestContext,
  type TestServer,
} from './helpers.ts'

/**
 * Email/password sign-up and sign-in go through better-auth's own `/api/auth/*` handler, so
 * these tests drive real HTTP the way the browser does — no invented API around them.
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

/** The cookie pairs from a response's `Set-Cookie`, ready to send back on the next request. */
function cookieFrom(res: Response): string {
  const cookies = res.headers.getSetCookie()
  if (cookies.length === 0) throw new Error('response carried no session cookie')
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ')
}

const credentials = {
  email: 'player@example.com',
  name: 'Player',
  password: 'correct horse battery',
}

describe('email/password sign-up', () => {
  test('creates a user with a credential account and signs them in', async () => {
    const res = await server.call('/api/auth/sign-up/email', { method: 'POST', body: credentials })
    expect(res.status).toBe(200)

    const [row] = await ctx.db.select().from(user).where(eq(user.email, credentials.email))
    expect(row?.name).toBe('Player')
    expect(row?.emailVerified).toBe(false)

    const [credential] = await ctx.db.select().from(account).where(eq(account.userId, row!.id))
    expect(credential?.providerId).toBe('credential')
    expect(credential?.password).toBeTruthy()
    expect(credential?.password).not.toContain(credentials.password)

    const me = await server.call('/api/me', { cookie: cookieFrom(res) })
    expect(me.status).toBe(200)
  })

  test('stores the display name trimmed', async () => {
    const email = 'trimmed@example.test'
    const res = await server.call('/api/auth/sign-up/email', {
      method: 'POST',
      body: { email, name: '  Trimmed  ', password: credentials.password },
    })
    expect(res.status).toBe(200)
    const [row] = await ctx.db.select().from(user).where(eq(user.email, email))
    expect(row?.name).toBe('Trimmed')
  })

  test('refuses a blank or overlong display name without creating a user', async () => {
    for (const [email, name] of [
      ['blank@example.test', '   '],
      ['long@example.test', 'x'.repeat(41)],
    ] as const) {
      const res = await server.call('/api/auth/sign-up/email', {
        method: 'POST',
        body: { email, name, password: credentials.password },
      })
      expect(res.status).toBe(400)
      expect(((await res.json()) as { code?: string }).code).toBe('INVALID_DISPLAY_NAME')
      expect(await ctx.db.select().from(user).where(eq(user.email, email))).toHaveLength(0)
    }
  })

  test('rejects an email that belongs to an existing Discord user', async () => {
    const discordUserId = await createUser(ctx, { name: 'Discord user' })
    const [discordUser] = await ctx.db.select().from(user).where(eq(user.id, discordUserId))

    const res = await server.call('/api/auth/sign-up/email', {
      method: 'POST',
      body: { ...credentials, email: discordUser!.email },
    })

    expect(res.status).toBe(422)
    expect(((await res.json()) as { code?: string }).code).toBe(
      'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
    )
    const rows = await ctx.db.select().from(user).where(eq(user.email, discordUser!.email))
    expect(rows).toHaveLength(1)
  })
})

describe('auth rate limiting', () => {
  test('the sixth sign-in attempt in a minute is refused', async () => {
    const limited = await createTestContext({ rateLimit: true })
    const limitedServer = createTestApp(limited)
    try {
      const body = { email: 'nobody@test.local', password: 'wrong password' }
      for (let attempt = 0; attempt < 5; attempt++) {
        const res = await limitedServer.call('/api/auth/sign-in/email', { method: 'POST', body })
        expect(res.status).toBe(401)
      }
      const blocked = await limitedServer.call('/api/auth/sign-in/email', { method: 'POST', body })
      expect(blocked.status).toBe(429)
    } finally {
      limitedServer.close()
      await limited.drop()
    }
  })
})

describe('email/password sign-in', () => {
  test('the right password signs in; the wrong one is refused', async () => {
    const ok = await server.call('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email: credentials.email, password: credentials.password },
    })
    expect(ok.status).toBe(200)
    expect((await server.call('/api/me', { cookie: cookieFrom(ok) })).status).toBe(200)

    const wrong = await server.call('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email: credentials.email, password: 'definitely wrong' },
    })
    expect(wrong.status).toBe(401)
    expect(((await wrong.json()) as { code?: string }).code).toBe('INVALID_EMAIL_OR_PASSWORD')
  })
})
