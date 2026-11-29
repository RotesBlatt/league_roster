import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { eq } from 'drizzle-orm'
import { matchBackfillAccounts, riotAccounts } from '../../src/db/schema.ts'
import { loadBackfill, startBackfill } from '../../src/lib/match-backfill-store.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * Starting and reading a backfill (match-history.md §4.5).
 *
 * The two rules that need rows to prove, not a pure function:
 *
 * - **one request per team**, so a second click while the first run is walking cannot buy a second
 *   walk of the same roster — and a request *after* the run finished is a legitimate top-up, not a
 *   duplicate;
 * - **the roster is the team's**, i.e. active members, live accounts: another tenant's member, an
 *   archived account and a disabled member cost nothing.
 *
 * The pure half — the presets and "is it finished" — is `packages/shared/test/backfill.test.ts`.
 */

let ctx: TestContext

const T0 = new Date('2026-11-29T12:00:00Z')
const T1 = new Date('2026-11-29T13:00:00Z')

async function addMemberAccount(
  teamId: string,
  options: { status?: 'active' | 'disabled'; archived?: boolean } = {},
): Promise<{ userId: string; accountId: string }> {
  const userId = await createUser(ctx)
  await addMembership(ctx, { teamId, userId, status: options.status ?? 'active' })

  const accountId = crypto.randomUUID()
  await ctx.db.insert(riotAccounts).values({
    id: accountId,
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1' as Platform,
    puuid: crypto.randomUUID(),
    archivedAt: options.archived ? new Date() : null,
    createdAt: new Date(),
  })

  return { userId, accountId }
}

type Roster = { teamId: string; captainId: string }

/** A team with a captain who is also a member (the normal shape), plus `accounts` more members. */
async function seedRoster(accounts: number): Promise<Roster> {
  const captainId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: captainId })
  await addMembership(ctx, { teamId, userId: captainId, role: 'captain', status: 'active' })
  await addMemberAccount(teamId)

  for (let i = 1; i < accounts; i += 1) await addMemberAccount(teamId)

  return { teamId, captainId }
}

/**
 * `requestedBy` must be a real user — the column has a foreign key, and a request attributed to
 * nobody would be a row no page could render. So the captain is the default, not a literal.
 */
const start = (roster: Roster, input: { games?: number; now?: Date } = {}) =>
  startBackfill(ctx.db, {
    teamId: roster.teamId,
    userId: roster.captainId,
    games: input.games ?? 20,
    now: input.now ?? T0,
  })

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('loadBackfill', () => {
  test('a team that never asked has no backfill at all', async () => {
    const roster = await seedRoster(2)

    expect(await loadBackfill(ctx.db, roster.teamId)).toBeNull()
  })
})

describe('startBackfill', () => {
  test('seeds one pending walk per account of the team, and reports running', async () => {
    const roster = await seedRoster(3)

    expect(await start(roster)).toEqual({ ok: true, accounts: 3 })

    const state = await loadBackfill(ctx.db, roster.teamId)

    expect(state).toMatchObject({
      games: 20,
      requestedAt: T0.toISOString(),
      requestsSpent: 0,
      gamesStored: 0,
      progress: { status: 'running', accounts: 3, finished: 0, accountsRemaining: 3 },
    })
  })

  test("another team's members cost this request nothing", async () => {
    const roster = await seedRoster(2)
    const strangerTeam = await seedTeam(ctx, { createdBy: roster.captainId })
    await addMemberAccount(strangerTeam)

    expect(await start(roster)).toEqual({ ok: true, accounts: 2 })
  })

  test('an archived account is not queued, and neither is a disabled member', async () => {
    const roster = await seedRoster(2)
    await addMemberAccount(roster.teamId, { archived: true })
    await addMemberAccount(roster.teamId, { status: 'disabled' })

    expect(await start(roster)).toEqual({ ok: true, accounts: 2 })
  })

  test('a team with no accounts is refused, and writes nothing', async () => {
    const captainId = await createUser(ctx)
    const teamId = await seedTeam(ctx, { createdBy: captainId })
    await addMembership(ctx, { teamId, userId: captainId, role: 'captain' })

    expect(await start({ teamId, captainId })).toEqual({ ok: false, reason: 'no_accounts' })
    // "fertig" over a request that fetched nothing is the lie `empty` exists to prevent
    expect(await loadBackfill(ctx.db, teamId)).toBeNull()
  })

  test('a second start while the first is running is refused, and replaces nothing', async () => {
    const roster = await seedRoster(2)
    await start(roster, { now: T0 })

    expect(await start(roster, { games: 100, now: T1 })).toEqual({
      ok: false,
      reason: 'running',
    })

    const state = await loadBackfill(ctx.db, roster.teamId)

    expect(state).toMatchObject({
      // the amount the running walk was started with, not the amount this click asked for
      games: 20,
      requestedAt: T0.toISOString(),
      progress: { accounts: 2 },
    })
  })

  test('two simultaneous starts produce exactly one run', async () => {
    const roster = await seedRoster(2)

    // the unique key on the team is what makes this safe; whichever loses answers 'running'
    const results = await Promise.all([start(roster), start(roster)])
    const accepted = results.filter((result) => result.ok)

    expect(accepted).toHaveLength(1)
    expect(await loadBackfill(ctx.db, roster.teamId)).toMatchObject({
      progress: { accounts: 2 },
    })
  })

  test('a finished run can be started again, and the new amount wins', async () => {
    const roster = await seedRoster(2)
    await start(roster, { now: T0 })

    // the worker's job, which does not exist yet: everything walked
    await ctx.db
      .update(matchBackfillAccounts)
      .set({ doneAt: T0 })
      .where(eq(matchBackfillAccounts.teamId, roster.teamId))

    expect((await loadBackfill(ctx.db, roster.teamId))?.progress.status).toBe('done')

    expect(await start(roster, { games: 100, now: T1 })).toEqual({ ok: true, accounts: 2 })

    const state = await loadBackfill(ctx.db, roster.teamId)

    expect(state).toMatchObject({
      games: 100,
      requestedAt: T1.toISOString(),
      // counters belong to the run that spent them; a new run starts at zero
      requestsSpent: 0,
      gamesStored: 0,
      progress: { status: 'running', finished: 0, accountsRemaining: 2 },
    })
  })
})
