import { describe, expect, test } from 'bun:test'
import {
  logBackfillDrain,
  logDbConnectFailed,
  logMatchSync,
  logMigrate,
  logServerStart,
  logServerStop,
  logUnhandled,
} from '../../src/lib/log/lifecycle.ts'
import { createLogger } from '../../src/lib/log/logger.ts'

function capture() {
  const lines: string[] = []
  const logger = createLogger({
    level: 'debug',
    destination: { write: (chunk) => lines.push(chunk) },
  })
  return {
    logger,
    records() {
      return lines
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    },
  }
}

describe('lifecycle events', () => {
  test('server.start lists port, db target, mode, auth url and trusted origins', () => {
    const s = capture()
    logServerStart(s.logger, {
      port: 3001,
      db: 'localhost:5432/lol',
      production: false,
      authBaseUrl: 'http://localhost:5173',
      trustedOrigins: ['http://localhost:5173', 'http://localhost:3001'],
    })

    expect(s.records()[0]).toMatchObject({
      event: 'server.start',
      level: 'info',
      port: 3001,
      db: 'localhost:5432/lol',
      env: 'development',
      authBaseUrl: 'http://localhost:5173',
      trustedOrigins: ['http://localhost:5173', 'http://localhost:3001'],
    })
  })

  test('server.stop records the signal', () => {
    const s = capture()
    logServerStop(s.logger, 'SIGTERM')
    expect(s.records()[0]).toMatchObject({ event: 'server.stop', level: 'info', signal: 'SIGTERM' })
  })

  test('db.connect_failed is an error with the target and the cause', () => {
    const s = capture()
    logDbConnectFailed(s.logger, 'localhost:5432/lol', new Error('refused'))

    const record = s.records()[0]
    expect(record).toMatchObject({
      event: 'db.connect_failed',
      level: 'error',
      target: 'localhost:5432/lol',
    })
    expect(record.error.message).toBe('refused')
  })

  test('db.migrate records folder and duration', () => {
    const s = capture()
    logMigrate(s.logger, 'apps/api/drizzle', 42)
    expect(s.records()[0]).toMatchObject({
      event: 'db.migrate',
      level: 'info',
      folder: 'apps/api/drizzle',
      ms: 42,
    })
  })

  test('process.unhandled_error records the kind and the error', () => {
    const s = capture()
    logUnhandled(s.logger, 'unhandledRejection', new Error('boom'))

    const record = s.records()[0]
    expect(record).toMatchObject({
      event: 'process.unhandled_error',
      level: 'error',
      kind: 'unhandledRejection',
    })
    expect(record.error.message).toBe('boom')
  })
})

describe('match.sync event', () => {
  const worked = {
    ran: true as const,
    accounts: 10,
    fetched: 12,
    created: 9,
    known: 14,
    onSkipList: 1,
    missing: 0,
    // non-zero means a payload shape we did not predict was skipped rather than crashing us (B4)
    unstoreable: 2,
    requests: 22,
    error: null,
  }

  test('a cycle with work is one info line carrying the budget numbers', () => {
    const s = capture()
    logMatchSync(s.logger, worked)

    expect(s.records()[0]).toMatchObject({
      event: 'match.sync',
      // this logger writes the level as a word, not pino's numeric code
      level: 'info',
      accounts: 10,
      requests: 22,
      created: 9,
      known: 14,
      unstoreable: 2,
    })
  })

  test('a cycle with nothing due is a debug line, not an hour of info noise', () => {
    const s = capture()
    logMatchSync(s.logger, { ...worked, accounts: 0, fetched: 0, created: 0, requests: 0 })

    expect(s.records()[0]).toMatchObject({ event: 'match.sync', level: 'debug' })
  })

  test('a cycle that stopped early carries the reason', () => {
    const s = capture()
    logMatchSync(s.logger, { ...worked, error: { kind: 'rate_limited', retryAfterSeconds: 30 } })

    expect(s.records()[0]).toMatchObject({ event: 'match.sync', stoppedBy: 'rate_limited' })
  })

  test('a second instance finding the lock held does not pretend it synced', () => {
    const s = capture()
    logMatchSync(s.logger, { ran: false })

    expect(s.records()[0]).toMatchObject({ event: 'match.sync.skipped' })
  })
})

/**
 * The backfill drain (match-history.md §4.5) runs beside the hourly cycle, so its line has to answer
 * one question at a glance: *did the cycle I just read also spend budget on history?*
 *
 * Same two-level rule as `match.sync`: a drain with no waiting team is `debug`, because the timer
 * wakes every minute and most of those minutes have nothing to serve.
 */
describe('logBackfillDrain', () => {
  test('a drain that served teams reports what it spent', () => {
    const s = capture()
    logBackfillDrain(s.logger, { teams: 2, complete: 1, accounts: 3, requests: 61 })

    expect(s.records()[0]).toMatchObject({
      event: 'match.backfill.drain',
      level: 'info',
      teams: 2,
      complete: 1,
      accounts: 3,
      requests: 61,
    })
  })

  test('a drain with nothing waiting is debug, not an info line every minute', () => {
    const s = capture()
    logBackfillDrain(s.logger, { teams: 0, complete: 0, accounts: 0, requests: 0 })

    expect(s.records()[0]).toMatchObject({ event: 'match.backfill.drain', level: 'debug' })
  })
})
