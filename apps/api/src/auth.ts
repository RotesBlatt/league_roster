import { DISPLAY_NAME_MAX, normalizeDisplayName } from '@lol/shared'
import { APIError, betterAuth } from 'better-auth'
import { createAuthDatabase, type Db, db as defaultDb } from './db/index.ts'
import { env } from './env.ts'
import { AUTH_RATE_LIMIT_RULES } from './lib/auth-rate-limit.ts'

/**
 * Origins allowed to call /api/auth/*.
 * WEB_ORIGIN is the Vite dev server, BETTER_AUTH_URL the deployed origin. When the public URL
 * points at this machine we also trust the API's own port, because `docker compose up` serves
 * the SPA and the API from http://localhost:<PORT> (no Vite in between).
 */
export const trustedOrigins = [
  ...new Set([
    env.webOrigin,
    env.betterAuthUrl,
    ...(env.betterAuthIsLocal
      ? [`http://localhost:${env.port}`, `http://127.0.0.1:${env.port}`]
      : []),
  ]),
]

export function createAuth(
  database: Db = defaultDb,
  /** tests turn the limiter on; otherwise better-auth enables it in production only */
  options: { rateLimit?: boolean } = {},
) {
  return betterAuth({
    baseURL: env.betterAuthUrl,
    secret: env.secret,
    database: createAuthDatabase(database),

    trustedOrigins,

    socialProviders: env.discordConfigured
      ? {
          // better-auth already requests identify+email for Discord; no custom scope needed.
          discord: {
            clientId: env.discord.clientId,
            clientSecret: env.discord.clientSecret,
          },
        }
      : {},

    // Email/password sits beside Discord; both providers sign into the same user table.
    emailAndPassword: { enabled: true },

    rateLimit: {
      enabled: options.rateLimit,
      customRules: AUTH_RATE_LIMIT_RULES,
    },

    // Every new user row goes through this, whichever provider created it: the name is the
    // profile fallback, so it must satisfy the same rule the profile itself enforces.
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const name = normalizeDisplayName(user.name)
            if (name === null) {
              throw new APIError('BAD_REQUEST', {
                code: 'INVALID_DISPLAY_NAME',
                message: `Display name must be 1 to ${DISPLAY_NAME_MAX} characters`,
              })
            }
            return { data: { ...user, name } }
          },
        },
      },
    },

    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24,
    },

    advanced: {
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        // Derived from the actual origin, not NODE_ENV: a container on http://localhost:3001
        // runs with NODE_ENV=production, and browsers drop `secure` cookies over plain http.
        secure: env.betterAuthUrl.startsWith('https://'),
      },
      // Behind Caddy/nginx the client IP arrives in x-forwarded-for; without it better-auth
      // falls back to one shared rate-limit bucket per path.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for', 'x-real-ip'] },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>

export const auth = createAuth()
