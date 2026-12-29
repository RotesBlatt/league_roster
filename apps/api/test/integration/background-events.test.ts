import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { riotAccounts, tournamentCodes, tournaments } from '../../src/db/schema.ts'
import { runBackfill } from '../../src/lib/match-backfill-run.ts'
import { startBackfill } from '../../src/lib/match-backfill-store.ts'
import { runMatchSyncTick } from '../../src/lib/match-sync-tick.ts'
import { storeRiotMatch } from '../../src/lib/riot-match-write.ts'
import { type Bus, createBus } from '../../src/realtime/bus.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient } from '../../src/riot/client.ts'
import type { RiotMatch } from '../../src/riot/mappers.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * The background loops publish `match:games` (realtime.md §12): the hourly sync tick (for every
 * team with a participant in a newly stored game), the tournament code poll (for the code's team),
 * and the backfill walk (for the team whose progress or games changed).
 */
let ctx: TestContext

const START_MS = 1795780800000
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
    gameVersion: '15.1.1',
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

const storedMatch = (riotMatchId: string): RiotMatch => ({
  riotMatchId,
  platformId: 'EUW1',
  gameStartAt: START,
  gameEndAt: new Date(START_MS + 1_800_000),
  durationSeconds: 1800,
  queueId: 0,
  mapId: 11,
  gameType: 'CUSTOM_GAME',
  gameVersion: '15.1.1',
  participants: Array.from({ length: 10 }, (_, index) => ({
    puuid: `puuid-${index + 1}`,
    side: index < 5 ? 100 : 200,
    slot: index + 1,
    championId: 101 + index,
    teamPosition: 'MIDDLE',
    win: index < 5,
    kills: 1,
    deaths: 1,
    assists: 2,
    cs: 104,
    goldEarned: 10_000,
    visionScore: 20,
  })),
})

const watch = (bus: Bus, teamId: string) => {
  const seen: string[] = []
  bus.subscribe({ teamId }, (event) => seen.push(event.kind))
  return seen
}

async function seedMember(puuid: string): Promise<{ userId: string; teamId: string }> {
  const userId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: userId })
  await addMembership(ctx, { teamId, userId })
  await ctx.db.insert(riotAccounts).values({
    id: crypto.randomUUID(),
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1' as Platform,
    puuid,
    fetchedAt: START,
    createdAt: new Date(),
  })
  return { userId, teamId }
}

const tick = (bus: Bus, riot: ReturnType<typeof createFakeRiotClient>) =>
  runMatchSyncTick({
    db: ctx.db,
    client: ctx.client,
    riot,
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    now: START,
    bus,
  })

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('the hourly sync tick publishes match:games', () => {
  test('every team with a participant in a newly stored game is notified', async () => {
    const a = await seedMember('puuid-1')
    const b = await seedMember('puuid-2')
    const unrelated = await seedMember('puuid-99')
    const bus = createBus()
    const seenA = watch(bus, a.teamId)
    const seenB = watch(bus, b.teamId)
    const seenUnrelated = watch(bus, unrelated.teamId)

    const riot = createFakeRiotClient({
      matchIds: { body: ['EUW1_777'] },
      match: (matchId) => ({ body: PAYLOAD(matchId) }),
    })
    const result = await tick(bus, riot)
    expect(result.ran).toBe(true)

    expect(seenA).toEqual(['match:games'])
    expect(seenB).toEqual(['match:games'])
    expect(seenUnrelated).toEqual([])
  })

  test('a tick that stores no game publishes nothing', async () => {
    const a = await seedMember('puuid-1')
    const bus = createBus()
    const seen = watch(bus, a.teamId)

    const riot = createFakeRiotClient({ matchIds: { body: [] } })
    await tick(bus, riot)

    expect(seen).toEqual([])
  })

  test('linking a tournament game notifies the tournament’s team', async () => {
    const owner = await createUser(ctx)
    const teamId = await seedTeam(ctx, { createdBy: owner })
    const tournamentId = crypto.randomUUID()
    await ctx.db.insert(tournaments).values({
      id: tournamentId,
      teamId,
      name: 'Prime League',
      platformId: 'euw1',
      kind: 'tournament',
      createdAt: new Date(),
    })
    await ctx.db
      .insert(tournamentCodes)
      .values({ code: 'EUW1-CODE', tournamentId, platformId: 'euw1' })
    await storeRiotMatch(ctx.db, storedMatch('EUW1_7123456789'), { now: START, raw: {} })

    const bus = createBus()
    const seen = watch(bus, teamId)
    const riot = createFakeRiotClient({
      matchIds: { body: [] },
      tournamentGameIds: { body: [7123456789] },
    })
    const result = await tick(bus, riot)
    expect(result.ran).toBe(true)
    if (!result.ran) return
    expect(result.tournamentLinked).toBe(1)
    expect(seen).toEqual(['match:games'])
  })
})

describe('the backfill walk publishes match:games', () => {
  test('a chunk that stores several games for one account publishes exactly one hint', async () => {
    const member = await seedMember('puuid-1')
    const queued = await startBackfill(ctx.db, {
      teamId: member.teamId,
      userId: member.userId,
      games: 20,
    })
    expect(queued.ok).toBe(true)

    const bus = createBus()
    const seen = watch(bus, member.teamId)
    const riot = createFakeRiotClient({
      matchIds: { body: ['EUW1_773', 'EUW1_772', 'EUW1_771'] },
      match: (matchId) => ({ body: PAYLOAD(matchId) }),
    })
    const result = await runBackfill({
      db: ctx.db,
      client: ctx.client,
      riot,
      bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
      teamId: member.teamId,
      now: START,
      bus,
    })

    expect(result.ran).toBe(true)
    if (result.ran) expect(result.created).toBe(3)
    expect(seen).toEqual(['match:games'])
  })
})
