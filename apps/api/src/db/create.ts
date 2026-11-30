import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema.ts'

export type Db = ReturnType<typeof createDb>['db']

/**
 * A database handle from a URL, and nothing else — **no `env` import, no module-level singleton**.
 *
 * This is deliberately a separate module from `db/index.ts`, which builds a default `Db` from `env`
 * the moment it is imported. Anything that only needs "connect to this URL" (a maintenance
 * entrypoint, a throwaway test database) must not have to satisfy the whole application
 * environment to get a connection: `env.ts` throws in production without `BETTER_AUTH_SECRET`, so
 * importing the singleton made `db/wipe-matches.ts` unreachable inside the container even though the
 * file shipped. `db/index.ts` re-exports everything here, so callers see no difference.
 *
 * postgres-js connects lazily, so creating this does not require a server.
 */
export function createDb(url: string) {
  const client = postgres(url, { max: 10, idle_timeout: 20, onnotice: () => {} })
  const db = drizzle({ client, schema })
  return { db, client, close: () => client.end({ timeout: 5 }) }
}
