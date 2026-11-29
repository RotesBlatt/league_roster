import { createApp } from './app.ts'
import { trustedOrigins } from './auth.ts'
import { client, db } from './db/index.ts'
import { env } from './env.ts'
import { createDestinations } from './lib/log/destinations.ts'
import {
  logBackfillDrain,
  logDbConnectFailed,
  logMatchSync,
  logServerStart,
  logServerStop,
  logUnhandled,
} from './lib/log/lifecycle.ts'
import { createLogger } from './lib/log/logger.ts'
import { drainBackfills } from './lib/match-backfill-run.ts'
import { runMatchSyncTick } from './lib/match-sync-tick.ts'
import { createTokenBucket } from './riot/bucket.ts'
import { createRiotClient } from './riot/client.ts'

export type { App } from './app.ts'

const destinations = await createDestinations(env.log)
const logger = createLogger({ level: env.log.level, destination: destinations })

// Fail fast and actionably, instead of erroring on the first request.
try {
  await client`select 1`
} catch (error) {
  logDbConnectFailed(logger, env.databaseTarget, error)
  await destinations.close()
  process.exit(1)
}

// one client **and one bucket**, handed to both the app and the loop: two of either would mean two
// budgets pretending to be one, and a refresh click could burst past the hourly cycle's allowance
const riot = createRiotClient({ apiKey: env.riot.apiKey })
const syncBucket = createTokenBucket()
const app = createApp({ logger, riot, riotBucket: syncBucket }).listen(env.port)
logServerStart(logger, {
  port: app.server?.port,
  db: env.databaseTarget,
  production: env.isProduction,
  authBaseUrl: env.betterAuthUrl,
  trustedOrigins,
})

/**
 * The hourly match sync (match-history.md §4.1). It wakes every minute and lets `dueAccounts`
 * decide, so a cycle missed by a deploy is not missed: "due" is state in the database, not a timer.
 *
 * **No `isRunning` boolean.** `pg_try_advisory_lock` is what keeps two instances — or a slow tick
 * and the next one — from cycling at once, and Postgres releases it when the connection drops, so a
 * crash cannot wedge the job. With no key there is nothing to sync, so the timer is not started and
 * the log says why once instead of a 403 every hour.
 */
const syncTimer = env.riotConfigured
  ? setInterval(() => {
      void runMatchSyncTick({
        db,
        client,
        riot,
        bucket: syncBucket,
        intervalMs: env.matchSync.minutes * 60_000,
      })
        .then(async (result) => {
          logMatchSync(logger, result)

          // the tick did not get the lock, so the drain will not either: skip the query, not the minute
          if (!result.ran) return

          /**
           * **Backfill, after the cycle and beside it** (match-history.md §4.5). By this line the
           * tick's advisory lock is already released, so a queued backfill can never make the tick
           * skip — and the drain re-acquires that same lock for each chunk, so the two still never
           * walk at the same moment.
           *
           * A drain with nothing queued costs one query and logs at `debug`. That is the point: the
           * timer does not need to know whether a captain pressed anything.
           */
          const drained = await drainBackfills({
            db,
            client,
            riot,
            bucket: syncBucket,
          })
          logBackfillDrain(logger, drained)
        })
        .catch((error: unknown) => logUnhandled(logger, 'unhandledRejection', error))
    }, 60_000)
  : null

if (!env.riotConfigured) {
  logger.info('match.sync.disabled', { reason: 'no RIOT_API_KEY' })
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    logServerStop(logger, signal)
    if (syncTimer) clearInterval(syncTimer)
    await app.stop()
    await destinations.close()
    process.exit(0)
  })
}

process.on('uncaughtException', (error) => {
  logUnhandled(logger, 'uncaughtException', error)
  void destinations.close().finally(() => process.exit(1))
})

process.on('unhandledRejection', (reason) => {
  logUnhandled(logger, 'unhandledRejection', reason)
  void destinations.close().finally(() => process.exit(1))
})
