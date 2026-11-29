import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { accountSyncs, matches, matchParticipants, riotAccounts } from '../../src/db/schema.ts'
import { dueAccounts, recordSyncOutcome, SYNC_INTERVAL_MS } from '../../src/lib/match-sync-state.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * The two queries behind the state machine (match-history.md §4.1, §5). The *rules* are unit-tested
 * (`match-sync-state.test.ts`); what is pinned here is the SQL they are applied to — the left join
 * that keeps a brand-new account due, and a cursor that comes from the stored rows rather than from
 * whatever a single walk happened to fetch.
 */

let ctx: TestContext

const HOUR = SYNC_INTERVAL_MS
const START = new Date('2026-11-27T12:00:00Z')

async function seedAccount(
  puuid = 'puuid-1',
  membership: 'active' | 'disabled' | 'none' = 'active',
): Promise<string> {
  const userId = await createUser(ctx)
  const id = crypto.randomUUID()

  await ctx.db.insert(riotAccounts).values({
    id,
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1',
    puuid,
    createdAt: new Date(),
  })

  if (membership !== 'none') {
    const teamId = await seedTeam(ctx, { createdBy: userId })
    await addMembership(ctx, {
      teamId,
      userId,
      status: membership === 'active' ? 'active' : 'disabled',
    })
  }

  return id
}

/** An account for a person who is on two teams — one account, still one due row. */
async function seedAccountOnTwoTeams(puuid = 'puuid-two-teams'): Promise<string> {
  const userId = await createUser(ctx)
  const id = crypto.randomUUID()

  await ctx.db.insert(riotAccounts).values({
    id,
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1',
    puuid,
    createdAt: new Date(),
  })

  for (const name of ['Alpha', 'Beta']) {
    const teamId = await seedTeam(ctx, { createdBy: userId, name })
    await addMembership(ctx, { teamId, userId })
  }

  return id
}

/** A stored Riot game with one of our participants — enough for the cursor query to see it. */
async function seedMatch(puuid: string, gameStartAt: Date): Promise<void> {
  const matchId = crypto.randomUUID()

  await ctx.db.insert(matches).values({
    id: matchId,
    source: 'riot',
    riotMatchId: `EUW1_${matchId.replace(/-/g, '').slice(0, 10)}`,
    gameStartAt,
  })
  await ctx.db.insert(matchParticipants).values({
    id: crypto.randomUUID(),
    matchId,
    side: 100,
    slot: 1,
    puuid,
  })
}

const state = async (riotAccountId: string) =>
  (await ctx.db.select().from(accountSyncs).where(eq(accountSyncs.riotAccountId, riotAccountId)))[0]

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('dueAccounts', () => {
  test('a brand-new account is due — the left join is the point', async () => {
    const id = await seedAccount()

    const due = await dueAccounts(ctx.db, { now: START })

    expect(due).toHaveLength(1)
    expect(due[0]).toMatchObject({ riotAccountId: id, puuid: 'puuid-1', platform: 'euw1' })
    // **not `null`**: the floor is the account's own `createdAt`, so a first tick asks for "since
    // you joined", not for Riot's newest hundred games (match-history.md §4.5)
    expect(due[0]?.since).toBeInstanceOf(Date)
  })

  test('an account nobody on a roster owns is not due — we do not spend budget on strangers', async () => {
    await seedAccount('puuid-no-team', 'none')

    expect(await dueAccounts(ctx.db, { now: START })).toHaveLength(0)
  })

  test('a disabled member is not due either — "active" is the word that matters', async () => {
    await seedAccount('puuid-disabled', 'disabled')

    expect(await dueAccounts(ctx.db, { now: START })).toHaveLength(0)
  })

  test('an archived account is not due — a removed account stops costing budget (§5.6)', async () => {
    const id = await seedAccount('puuid-archived')
    await ctx.db.update(riotAccounts).set({ archivedAt: new Date() }).where(eq(riotAccounts.id, id))

    expect(await dueAccounts(ctx.db, { now: START })).toHaveLength(0)
  })

  test('a member of two teams is one account, not two — the membership join must not multiply', async () => {
    const id = await seedAccountOnTwoTeams()

    const due = await dueAccounts(ctx.db, { now: START })
    expect(due).toHaveLength(1)
    expect(due[0]?.riotAccountId).toBe(id)
  })

  test('a member of another team is due — the fetch is global, only the roster gate is not', async () => {
    // someone else's team, someone else's player: one stored game still serves every team (§5.2)
    const id = await seedAccount('puuid-elsewhere')

    const due = await dueAccounts(ctx.db, { now: START })
    expect(due.map((account) => account.riotAccountId)).toEqual([id])
  })

  test('an account attempted a moment ago is not due, one attempted an hour ago is', async () => {
    const fresh = await seedAccount('puuid-fresh')
    const stale = await seedAccount('puuid-stale')

    await recordSyncOutcome(ctx.db, { riotAccountId: fresh, error: null, now: START })
    await recordSyncOutcome(ctx.db, {
      riotAccountId: stale,
      error: null,
      now: new Date(START.getTime() - HOUR),
    })

    const due = await dueAccounts(ctx.db, { now: START })
    expect(due.map((account) => account.riotAccountId)).toEqual([stale])
  })

  test('a failing account waits its doubled delay', async () => {
    const id = await seedAccount()

    // three consecutive failures: the delay is two hours, not one
    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: { kind: 'timeout' }, now: START })
    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: { kind: 'timeout' }, now: START })
    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: { kind: 'timeout' }, now: START })

    expect(await dueAccounts(ctx.db, { now: new Date(START.getTime() + HOUR) })).toHaveLength(0)
    expect(await dueAccounts(ctx.db, { now: new Date(START.getTime() + 2 * HOUR) })).toHaveLength(1)
  })

  test('the cursor travels with the account, so the walk knows where to start', async () => {
    const id = await seedAccount()
    await seedMatch('puuid-1', START)
    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: null, now: START })

    const due = await dueAccounts(ctx.db, { now: new Date(START.getTime() + HOUR) })
    expect(due[0]?.since?.toISOString()).toBe(START.toISOString())
  })
})

describe('recordSyncOutcome', () => {
  test('a success stamps the attempt and derives the cursor from the stored rows', async () => {
    const id = await seedAccount()
    await seedMatch('puuid-1', new Date(START.getTime() - HOUR))
    await seedMatch('puuid-1', START)
    // somebody else's game: it must not become this account's cursor
    await seedMatch('puuid-other', new Date(START.getTime() + HOUR))

    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: null, now: START })

    const row = await state(id)
    expect(row?.lastAttemptAt?.toISOString()).toBe(START.toISOString())
    expect(row?.lastSuccessAt?.toISOString()).toBe(START.toISOString())
    expect(row?.consecutiveFailures).toBe(0)
    expect(row?.lastError).toBeNull()
    expect(row?.newestMatchStartAt?.toISOString()).toBe(START.toISOString())
  })

  test('a failure records the attempt and the reason, and never moves the cursor', async () => {
    const id = await seedAccount()
    await seedMatch('puuid-1', START)
    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: null, now: START })

    const later = new Date(START.getTime() + HOUR)
    await recordSyncOutcome(ctx.db, {
      riotAccountId: id,
      error: { kind: 'rate_limited', retryAfterSeconds: 30 },
      now: later,
    })

    const row = await state(id)
    expect(row?.lastAttemptAt?.toISOString()).toBe(later.toISOString())
    expect(row?.lastError).toBe('rate_limited')
    expect(row?.consecutiveFailures).toBe(1)
    // the cursor is where the failed walk began — advancing it would skip the games it timed out on
    expect(row?.newestMatchStartAt?.toISOString()).toBe(START.toISOString())
    // and a failure is not a success
    expect(row?.lastSuccessAt?.toISOString()).toBe(START.toISOString())
  })

  test('failures count up in the database, and a success resets them', async () => {
    const id = await seedAccount()

    for (const _ of [1, 2]) {
      await recordSyncOutcome(ctx.db, { riotAccountId: id, error: { kind: 'timeout' }, now: START })
    }
    expect((await state(id))?.consecutiveFailures).toBe(2)

    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: null, now: START })
    expect((await state(id))?.consecutiveFailures).toBe(0)
  })

  test('a success with no games for the account keeps whatever cursor there was', async () => {
    const id = await seedAccount()
    await seedMatch('puuid-1', START)
    await recordSyncOutcome(ctx.db, { riotAccountId: id, error: null, now: START })

    // the games were removed (a manual cleanup, say) — a success must not erase the cursor
    await ctx.db.delete(matches)
    await recordSyncOutcome(ctx.db, {
      riotAccountId: id,
      error: null,
      now: new Date(START.getTime() + HOUR),
    })

    expect((await state(id))?.newestMatchStartAt?.toISOString()).toBe(START.toISOString())
  })
})
