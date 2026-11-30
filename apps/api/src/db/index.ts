import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { env } from '../env.ts'
import { createDb, type Db } from './create.ts'
import * as schema from './schema.ts'

export type { Db }
/**
 * The application's database module: re-exports the pure factory from `create.ts` **and** builds the
 * default `Db` from `env` for the app. Importing this file validates the whole environment, which is
 * correct for the API and wrong for a maintenance entrypoint — those import `create.ts` directly.
 */
export { createDb, schema }

const defaultDb = createDb(env.databaseUrl)

export const db = defaultDb.db
export const client = defaultDb.client
export const closeDb = defaultDb.close

/** Better Auth adapter for an arbitrary Db (used by createAuth). */
export const createAuthDatabase = (database: Db) =>
  drizzleAdapter(database, { provider: 'pg', schema })
