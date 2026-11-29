import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { matchSkips } from '../../src/db/schema.ts'
import { recordSkippedMatches, wasSkipped } from '../../src/lib/match-skip.ts'
import { createTestContext, type TestContext } from './helpers.ts'

/**
 * The skip list (match-history.md §4.3, §5) — the one table whose whole purpose is to *not* do work.
 *
 * Riot lists games it will not serve: transient gaps, and very old games get pruned. Without a
 * record, every hourly cycle asks for them again and calls it progress; the retry *is* the bug. So
 * the row is the fix, and the two properties that matter are:
 *
 * - a skip is written once and re-writing it changes nothing (the walk may report the same 404 twice
 *   across two deploys, and that must not become an error or a duplicate);
 * - asking "was this skipped?" is a primary-key probe, cheap enough to run before every fetch.
 */

let ctx: TestContext

const NOW = new Date('2026-11-27T12:00:00Z')

const skips = () => ctx.db.select().from(matchSkips)

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('recordSkippedMatches', () => {
  test('one row per id, with the reason and when we gave up', async () => {
    await recordSkippedMatches(ctx.db, {
      ids: ['EUW1_1', 'EUW1_2'],
      reason: 'not_found',
      now: NOW,
    })

    const rows = await skips()
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.matchId).sort()).toEqual(['EUW1_1', 'EUW1_2'])
    expect(rows[0]?.reason).toBe('not_found')
    expect(rows[0]?.attempts).toBe(1)
    expect(rows[0]?.lastAttemptAt.toISOString()).toBe(NOW.toISOString())
  })

  test('writing the same skip twice changes nothing', async () => {
    await recordSkippedMatches(ctx.db, { ids: ['EUW1_1'], reason: 'not_found', now: NOW })
    await recordSkippedMatches(ctx.db, {
      ids: ['EUW1_1'],
      reason: 'not_found',
      now: new Date(NOW.getTime() + 60_000),
    })

    const rows = await skips()
    expect(rows).toHaveLength(1)
    // not an attempt count: we did not fetch it again, so there is no second attempt to count
    expect(rows[0]?.attempts).toBe(1)
    expect(rows[0]?.lastAttemptAt.toISOString()).toBe(NOW.toISOString())
  })

  test('an empty list writes nothing at all — no query for "no games"', async () => {
    await recordSkippedMatches(ctx.db, { ids: [], reason: 'not_found', now: NOW })

    expect(await skips()).toHaveLength(0)
  })
})

describe('wasSkipped', () => {
  test('true for a recorded id, false for one we have never seen', async () => {
    await recordSkippedMatches(ctx.db, { ids: ['EUW1_1'], reason: 'not_found', now: NOW })

    expect(await wasSkipped(ctx.db, 'EUW1_1')).toBe(true)
    expect(await wasSkipped(ctx.db, 'EUW1_2')).toBe(false)
  })

  test('answering writes nothing — it is asked before every fetch', async () => {
    await wasSkipped(ctx.db, 'EUW1_1')
    await wasSkipped(ctx.db, 'EUW1_1')

    expect(await skips()).toHaveLength(0)
  })
})
