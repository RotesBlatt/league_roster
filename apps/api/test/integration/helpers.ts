import { createHmac } from 'node:crypto'
import { join } from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import type { PgDialect } from 'drizzle-orm/pg-core'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { createApp } from '../../src/app.ts'
import { type Auth, createAuth } from '../../src/auth.ts'
import { createDb, type Db } from '../../src/db/index.ts'
import { account, memberships, session, teams, user } from '../../src/db/schema.ts'
import { env } from '../../src/env.ts'
import type { HexserveClient } from '../../src/hexserve/client.ts'
import type { Logger } from '../../src/lib/log/logger.ts'
import { type Bus, createBus } from '../../src/realtime/bus.ts'
import type { TokenBucket } from '../../src/riot/bucket.ts'
import type { RiotClient } from '../../src/riot/client.ts'
import type { Throttle } from '../../src/riot/throttle.ts'

const adminUrl = process.env.TEST_DATABASE_URL
if (!adminUrl) {
  throw new Error('TEST_DATABASE_URL is not set — run `bun run test:db` instead of `bun test`.')
}

export const migrationsFolder = join(import.meta.dir, '../../drizzle')

/**
 * Applies only the first `count` migrations, leaving the database in the shape an older
 * release shipped. A test can then put rows in it and apply the rest — which is the one
 * state every migration actually meets in production, and the one an empty database never is.
 */
export async function migrateTo(db: Db, count: number): Promise<void> {
  const files = readMigrationFiles({ migrationsFolder })
  // `dialect` is not part of the public PgDatabase type, but it is the handle drizzle's
  // own `migrate()` calls, and it already accepts a slice of the migration list.
  const { dialect, session } = db as unknown as {
    dialect: PgDialect
    session: Parameters<PgDialect['migrate']>[1]
  }
  await dialect.migrate(files.slice(0, count), session, { migrationsFolder })
}

export type TestContext = {
  db: Db
  /** The postgres-js handle: the sync lock needs `reserve()`, i.e. a connection it can hold. */
  client: ReturnType<typeof createDb>['client']
  auth: Auth
  url: string
  close: () => Promise<void>
  drop: () => Promise<void>
}

/** Creates a throwaway database, migrates it, and returns a wired context. */
export async function createTestContext(
  options: { migrate?: boolean; rateLimit?: boolean } = {},
): Promise<TestContext> {
  const name = `lol_test_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
  const admin = postgres(adminUrl!, { max: 1, onnotice: () => {} })
  await admin.unsafe(`CREATE DATABASE "${name}"`)

  const target = new URL(adminUrl!)
  target.pathname = `/${name}`

  const { db, client, close } = createDb(target.toString())
  if (options.migrate ?? true) {
    await migrate(db, { migrationsFolder })
  }

  return {
    db,
    client,
    url: target.toString(),
    auth: createAuth(db, { rateLimit: options.rateLimit }),
    close,
    drop: async () => {
      await close()
      await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
      await admin.end()
    },
  }
}

/**
 * A user is only an identity: role/status live on `membership`, so a fresh user is
 * "signed in, not in any team". Use `seedTeam` + `addMembership` to place them.
 */
export async function createUser(
  ctx: TestContext,
  input: { name?: string; discordId?: string } = {},
): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date()
  await ctx.db.insert(user).values({
    id,
    name: input.name ?? `User ${id.slice(0, 4)}`,
    email: `${id}@test.local`,
    emailVerified: false,
    image: null,
    createdAt: now,
    updatedAt: now,
  })

  if (input.discordId) {
    await ctx.db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: input.discordId,
      providerId: 'discord',
      userId: id,
      createdAt: now,
      updatedAt: now,
    })
  }

  return id
}

export async function seedTeam(
  ctx: TestContext,
  input: { createdBy: string; name?: string; slug?: string; shortName?: string },
): Promise<string> {
  const id = crypto.randomUUID()
  await ctx.db.insert(teams).values({
    id,
    name: input.name ?? `Team ${id.slice(0, 4)}`,
    shortName: input.shortName ?? null,
    slug: input.slug ?? `team-${id.slice(0, 8)}`,
    createdAt: new Date(),
    createdBy: input.createdBy,
  })
  return id
}

export async function addMembership(
  ctx: TestContext,
  input: {
    teamId: string
    userId: string
    role?: 'captain' | 'member'
    status?: 'active' | 'disabled'
  },
): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date()
  await ctx.db.insert(memberships).values({
    id,
    teamId: input.teamId,
    userId: input.userId,
    role: input.role ?? 'member',
    status: input.status ?? 'active',
    joinedAt: now,
    updatedAt: now,
  })
  return id
}

/**
 * Inserts a session row and builds the cookie better-auth expects.
 * Signature = HMAC-SHA256(secret, token) base64, exactly like better-auth's signCookieValue.
 */
export async function createSessionCookie(ctx: TestContext, userId: string): Promise<string> {
  const token = crypto.randomUUID().replace(/-/g, '')
  const now = new Date()
  await ctx.db.insert(session).values({
    id: crypto.randomUUID(),
    token,
    expiresAt: new Date(now.getTime() + 86_400_000),
    createdAt: now,
    updatedAt: now,
    ipAddress: null,
    userAgent: 'bun-test',
    userId,
  })

  const signature = createHmac('sha256', env.secret).update(token).digest('base64')
  return `better-auth.session_token=${token}.${encodeURIComponent(signature)}`
}

/** The cookie pairs from a response's `Set-Cookie`, ready to send back on the next request. */
export function cookieFrom(res: Response): string {
  const cookies = res.headers.getSetCookie()
  if (cookies.length === 0) throw new Error('response carried no session cookie')
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ')
}

export type TestServer = {
  bus: Bus
  call: (
    path: string,
    options?: { method?: string; body?: unknown; cookie?: string },
  ) => Promise<Response>
  port: number
  close: () => void
}

/**
 * Real HTTP on an ephemeral port. `app.handle(request)` does not route in this Elysia build
 * (routes only serve once listening), so tests go over the socket like a browser would.
 */
export type TestAppOptions = {
  spaDist?: string
  logger?: Logger
  riot?: RiotClient
  riotThrottle?: Throttle
  /** a fast bucket: sync tests count requests, they must not wait for the real budget */
  riotBucket?: TokenBucket
  hexserve?: HexserveClient
  bus?: Bus
  eventKeepaliveMs?: number
}

export function createTestApp(ctx: TestContext, options: TestAppOptions = {}): TestServer {
  const bus = options.bus ?? createBus()
  const app = createApp({ db: ctx.db, auth: ctx.auth, client: ctx.client, ...options, bus })
  app.listen(0)

  const port = (app.server as { port?: number } | undefined)?.port
  if (!port) throw new Error('test server did not start')

  return {
    bus,
    port,
    close: () => app.stop(),
    call: async (path, options = {}) => {
      const headers = new Headers()
      if (options.cookie) headers.set('cookie', options.cookie)
      if (options.body !== undefined) headers.set('content-type', 'application/json')

      return fetch(`http://127.0.0.1:${port}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      })
    },
  }
}
