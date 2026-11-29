import { describe, expect, test } from 'bun:test'
import { backfillRetryable } from '../../src/lib/match-backfill-run.ts'
import type { RiotError } from '../../src/riot/mappers.ts'

/**
 * "Is this account worth asking again?" (match-history.md §4.5)
 *
 * A backfill is a **bounded** one-off. The hourly loop can afford to keep an account queued for
 * weeks, because its retry is free when the account is not due. A backfill has no such filter, so an
 * account that can never succeed would be retried every minute forever — spending a request each
 * time and, worse, keeping the run `running` so the page polls and the buttons stay hidden.
 *
 * The distinction is the one `account_sync` already makes (`isAccountFailure`, §4.2): a puuid Riot
 * will not list or cannot decrypt is **about the account**; a rate limit, an expired key or an
 * outage is **about us**, and next minute may be fine.
 */
describe('backfillRetryable', () => {
  test('a refusal that belongs to the account is not retried', () => {
    // `bad_request` is the real one: "Exception decrypting <puuid>" is a 400 (observed 2026-11-29)
    for (const kind of ['not_found', 'bad_request'] as const) {
      expect(backfillRetryable({ kind })).toBe(false)
    }
  })

  test('a failure that belongs to us or the network is retried', () => {
    const errors: RiotError[] = [
      { kind: 'rate_limited', retryAfterSeconds: 30 },
      { kind: 'forbidden' },
      { kind: 'unavailable' },
      { kind: 'timeout' },
    ]

    for (const error of errors) expect(backfillRetryable(error)).toBe(true)
  })
})
