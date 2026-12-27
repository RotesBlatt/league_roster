import { APIError } from 'better-auth'
import { and, eq } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import type { Auth } from '../auth.ts'
import type { Db } from '../db/index.ts'
import { account } from '../db/schema.ts'
import type { AuthPlugin } from '../plugins/auth.ts'

const passwordBody = t.Object({
  newPassword: t.String({ minLength: 1 }),
  currentPassword: t.Optional(t.String()),
})

/** True when the user already has a credential account with a password to verify against. */
async function userHasPassword(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    .limit(1)
  return Boolean(row?.password)
}

/**
 * The one place the SPA touches credentials. better-auth's `setPassword` is server-only and
 * `changePassword` needs a current password, so the API reads whether one exists and calls the
 * matching server API on the signed-in user's behalf.
 */
export function createMePasswordRoutes(db: Db, auth: Auth, authPlugin: AuthPlugin) {
  return (
    new Elysia({ prefix: '/me/password' })
      .use(authPlugin)
      /** Drives the settings section: "Set password" when false, "Change password" when true. */
      .get('/', async ({ me }) => ({ hasPassword: await userHasPassword(db, me.id) }), {
        auth: true,
      })
      .post(
        '/',
        async ({ body, me, request, status }) => {
          if (await userHasPassword(db, me.id)) {
            return status(422, {
              code: 'CURRENT_PASSWORD_REQUIRED',
              message: 'Current password is required',
            })
          }

          try {
            await auth.api.setPassword({
              body: { newPassword: body.newPassword },
              headers: request.headers,
            })
            return { hasPassword: true }
          } catch (error) {
            if (error instanceof APIError) return status(error.statusCode, error.body)
            throw error
          }
        },
        { auth: true, body: passwordBody },
      )
  )
}

export type MePasswordRoutes = ReturnType<typeof createMePasswordRoutes>
