import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { matchRefreshes, riotAccounts } from '../../src/db/schema.ts'
import { runTeamRefresh } from '../../src/lib/match-refresh-write.ts'
import { withMatchSyncLock } from '../../src/lib/match-sync-tick.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotClient } from '../../src/riot/client.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * The **Jetzt aktualisieren** button (match-history.md §4.6).
 *
 * What is being protected is one shared Riot budget, so the two tests that matter are:
 *
 * - a second click inside the cooldown makes **zero** Riot requests (not "fewer");
 * - the cooldown belongs to the **team**, so a second member's click is refused too.
 *
 * And one that is easy to get wrong: the cooldown is spent **on attempt**. A cycle that dies on a
 * 429 must still count, otherwise the retry storm is free.
 */

let ctx: TestContext

const START_MS = 1795780800000 // 2026-11-27T12:00:00Z
const START = new Date(START_MS)

const PAYLOAD = (matchId: string) => ({
  metadata: { dataVersion: '2', matchId, participants: [] },
  info: {
    gameStartTimestamp: START_MS,
    gameEndTimestamp: START_MS + 1_800_000,
    gameDuration: 1800,
    gameId: Number(matchId.split('_')[1]),
    queueId: 440,
    mapId: 11,
    gameType: 'MATCHED_GAME',
    gameVersion: '16.21.1.1',
    platformId: 'EUW1',
    participants: Array.from({ length: 10 }, (_, index) => ({
      puuid: `puuid-${index + 1}`,
      teamId: index < 5 ? 100 : 200,
      participantId: index + 1,
      championId: 101 + index,
      teamPosition: 'MIDDLE',
      win: index < 5,
      kills: 1,
      deaths: 1,
      assists: 2,
      totalMinionsKilled: 100,
      neutralMinionsKilled: 4,
      goldEarned: 10_000,
      visionScore: 20,
    })),
  },
})

const listCalls = (riot: FakeRiotClient) => riot.calls.filter((url) => url.includes('/by-puuid/'))

type Team = { teamId: string; members: { userId: string; puuid: string; accountId: string }[] }

/** A team whose members each have one live account. */
async function seedTeamWithAccounts(
  puuids: string[],
  options: { status?: 'active' | 'disabled'; archived?: boolean } = {},
): Promise<Team> {
  const captain = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: captain })
  const members: Team['members'] = []

  for (const puuid of puuids) {
    const userId = await createUser(ctx)
    await addMembership(ctx, { teamId, userId, status: options.status ?? 'active' })

    const accountId = crypto.randomUUID()
    await ctx.db.insert(riotAccounts).values({
      id: accountId,
      userId,
      gameName: 'Test',
      tagLine: 'EUW',
      platform: 'euw1' as Platform,
      puuid,
      archivedAt: options.archived ? new Date() : null,
      createdAt: new Date(),
    })

    members.push({ userId, puuid, accountId })
  }

  return { teamId, members }
}

function refresh(team: Team, overrides: Partial<Parameters<typeof runTeamRefresh>[0]> = {}) {
  return runTeamRefresh({
    db: ctx.db,
    client: ctx.client,
    // a default fake that lists one game; the cooldown tests override it anyway
    riot: fakeRiot(['EUW1_777']).riot,
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    teamId: team.teamId,
    userId: team.members[0]?.userId ?? 'nobody',
    now: START,
    ...overrides,
  })
}

/** A fake listing one new game per call. */
function fakeRiot(ids: string[] = ['EUW1_777']) {
  const riot = createFakeRiotClient({
    matchIds: { body: ids },
    match: (matchId) => ({ body: PAYLOAD(matchId) }),
  })
  return { riot }
}

const refreshRows = () => ctx.db.select().from(matchRefreshes)

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('runTeamRefresh — the first click', () => {
  test('syncs this team’s accounts and records the attempt', async () => {
    const team = await seedTeamWithAccounts(['puuid-a'])
    const { riot } = fakeRiot()

    const result = await refresh(team, { riot })

    expect(result).toMatchObject({ ok: true, newMatches: 1, partial: false })
    expect(listCalls(riot)).toHaveLength(1)

    const rows = await refreshRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.teamId).toBe(team.teamId)
    expect(rows[0]?.lastOutcome).toBe('ok')
    expect(rows[0]?.lastManualRefreshBy).toBe(team.members[0]?.userId)
    expect(rows[0]?.lastManualRefreshAt.toISOString()).toBe(START.toISOString())
  })

  test('syncs only this team’s accounts, never another team’s', async () => {
    const mine = await seedTeamWithAccounts(['puuid-mine'])
    const theirs = await seedTeamWithAccounts(['puuid-theirs'])
    const { riot } = fakeRiot()

    await refresh(mine, { riot })

    const asked = listCalls(riot).map((url) => new URL(url).pathname)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain('puuid-mine')
    expect(theirs.teamId).not.toBe(mine.teamId)
  })

  test('skips an archived account — a removed account is not refreshed back to life', async () => {
    const team = await seedTeamWithAccounts(['puuid-archived'], { archived: true })
    const { riot } = fakeRiot()

    const result = await refresh(team, { riot })

    expect(result.ok).toBe(true)
    expect(listCalls(riot)).toHaveLength(0)
  })

  test('skips a disabled member’s account, the same gate the hourly loop uses', async () => {
    const team = await seedTeamWithAccounts(['puuid-disabled'], { status: 'disabled' })
    const { riot } = fakeRiot()

    await refresh(team, { riot })

    expect(listCalls(riot)).toHaveLength(0)
  })
})

describe('runTeamRefresh — the cooldown', () => {
  test('a second click inside the cooldown spends nothing on Riot', async () => {
    const team = await seedTeamWithAccounts(['puuid-a'])
    const first = await refresh(team, { riot: fakeRiot().riot })
    expect(first.ok).toBe(true)

    const { riot } = fakeRiot(['EUW1_888'])
    const second = await refresh(team, { riot, now: new Date(START_MS + 60_000) })

    expect(second).toEqual({ ok: false, reason: 'cooldown', retryAfterSeconds: 540 })
    expect(riot.calls).toHaveLength(0)
  })

  test('it is the team’s cooldown, not the person’s — a second member is refused too', async () => {
    const team = await seedTeamWithAccounts(['puuid-a', 'puuid-b'])
    await refresh(team, { riot: fakeRiot().riot })

    const { riot } = fakeRiot(['EUW1_888'])
    const other = await refresh(team, {
      riot,
      userId: team.members[1]?.userId ?? '',
      now: new Date(START_MS + 60_000),
    })

    expect(other).toMatchObject({ ok: false, reason: 'cooldown' })
    expect(riot.calls).toHaveLength(0)
  })

  test('after the cooldown it works again', async () => {
    const team = await seedTeamWithAccounts(['puuid-a'])
    await refresh(team, { riot: fakeRiot().riot })

    const { riot } = fakeRiot(['EUW1_888'])
    const again = await refresh(team, { riot, now: new Date(START_MS + 10 * 60_000) })

    expect(again.ok).toBe(true)
    expect(listCalls(riot)).toHaveLength(1)
  })

  test('a failing cycle still spends the cooldown — spent on attempt, not on success', async () => {
    const team = await seedTeamWithAccounts(['puuid-a'])

    const failing = createFakeRiotClient({ matchIds: { status: 429, retryAfter: '30' } })
    const first = await refresh(team, { riot: failing })

    expect(first.ok).toBe(true)
    expect((await refreshRows())[0]?.lastOutcome).toBe('rate_limited')

    const { riot } = fakeRiot(['EUW1_888'])
    const second = await refresh(team, { riot, now: new Date(START_MS + 60_000) })

    expect(second).toMatchObject({ ok: false, reason: 'cooldown' })
    expect(riot.calls).toHaveLength(0)
  })
})

describe('runTeamRefresh — one cycle at a time', () => {
  test('a click while the sync lock is held answers "running" and asks Riot nothing', async () => {
    const team = await seedTeamWithAccounts(['puuid-a'])
    const { riot } = fakeRiot()

    const inner = await withMatchSyncLock(ctx.client, () => refresh(team, { riot }))

    expect(inner).toEqual({ ok: false, reason: 'running' })
    expect(riot.calls).toHaveLength(0)
    // and the cooldown was not spent by a click that never ran
    expect(await refreshRows()).toHaveLength(0)
  })
})
