import type { RiotError } from '../../riot/mappers.ts'
import type { Logger } from './logger.ts'

export type ServerStartInfo = {
  port?: number
  db: string
  production: boolean
  authBaseUrl: string
  trustedOrigins: readonly string[]
}

/**
 * Lifecycle events live here, spelled once, so the composition roots (`index.ts`,
 * `db/migrate.ts`) stay thin and the event names/fields have unit tests.
 */
export function logServerStart(logger: Logger, info: ServerStartInfo): void {
  logger.info('server.start', {
    port: info.port,
    db: info.db,
    env: info.production ? 'production' : 'development',
    authBaseUrl: info.authBaseUrl,
    trustedOrigins: [...info.trustedOrigins],
  })
}

export function logServerStop(logger: Logger, signal: string): void {
  logger.info('server.stop', { signal })
}

export function logDbConnectFailed(logger: Logger, target: string, error: unknown): void {
  logger.error('db.connect_failed', {
    target,
    error,
    hints: ['docker compose up -d db', 'check DATABASE_URL in .env'],
  })
}

export function logMigrate(logger: Logger, folder: string, ms: number): void {
  logger.info('db.migrate', { folder, ms })
}

export function logUnhandled(
  logger: Logger,
  kind: 'uncaughtException' | 'unhandledRejection',
  error: unknown,
): void {
  logger.error('process.unhandled_error', { kind, error })
}

/**
 * One line per match-sync cycle (§12 step 8), so "did it do the thing?" is answerable without a
 * database query: how many accounts were walked, what the cycle cost in requests, and what those
 * requests bought.
 *
 * Two levels, on purpose. The timer wakes every minute and an idle hour would otherwise bury the
 * line that mattered, so a cycle with nothing due is `debug`. A cycle that stopped early carries
 * `stoppedBy` rather than a second event name — one event, one shape, greppable.
 */
export type MatchSyncSummary =
  | { ran: false }
  | {
      ran: true
      accounts: number
      fetched: number
      created: number
      known: number
      onSkipList: number
      missing: number
      /** Games skipped because our schema could not hold them (B4) — 0 in the normal case. */
      unstoreable: number
      requests: number
      error: RiotError | null
    }

export function logMatchSync(logger: Logger, summary: MatchSyncSummary): void {
  if (!summary.ran) {
    // not a failure: another instance holds the lock, and this cycle is correctly doing nothing
    logger.debug('match.sync.skipped', { reason: 'locked' })
    return
  }

  const fields = {
    accounts: summary.accounts,
    requests: summary.requests,
    fetched: summary.fetched,
    created: summary.created,
    known: summary.known,
    onSkipList: summary.onSkipList,
    missing: summary.missing,
    unstoreable: summary.unstoreable,
    stoppedBy: summary.error?.kind ?? null,
  }

  if (summary.accounts === 0) logger.debug('match.sync', fields)
  else logger.info('match.sync', fields)
}

/**
 * The backfill drain (match-history.md §4.5). One line per drain, answering the question the
 * `match.sync` line beside it cannot: *did this cycle also spend budget on history?*
 *
 * Same two-level rule: the timer wakes every minute, and a minute with no waiting team would
 * otherwise bury the line that mattered under an hour of info noise.
 */
export type BackfillDrainSummary = {
  /** Teams the drain attempted. `0` means nothing was queued, not that it failed. */
  teams: number
  /** Teams whose run finished during this drain. */
  complete: number
  accounts: number
  requests: number
}

export function logBackfillDrain(logger: Logger, summary: BackfillDrainSummary): void {
  if (summary.teams === 0) {
    logger.debug('match.backfill.drain', { teams: 0 })
    return
  }

  logger.info('match.backfill.drain', {
    teams: summary.teams,
    complete: summary.complete,
    accounts: summary.accounts,
    requests: summary.requests,
  })
}
