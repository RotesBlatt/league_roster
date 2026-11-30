import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { eq } from 'drizzle-orm'
import {
  matches,
  matchParticipants,
  tournamentCodes,
  tournamentGames,
  tournaments,
} from '../../src/db/schema.ts'
import { storeRiotMatch } from '../../src/lib/riot-match-write.ts'
import { linkTournamentGames } from '../../src/lib/tournament-write.ts'
import { createTokenBucket } from '../../src/riot/bucket.ts'
import { createFakeRiotClient, type FakeRiotClient } from '../../src/riot/client.ts'
import type { RiotMatch } from '../../src/riot/mappers.ts'
import { createTestContext, createUser, seedTeam, type TestContext } from './helpers.ts'

/**
 * `linkTournamentGames` — the exact join (match-history.md §4.7).
 *
 * `games/by-code` returns Riot's numeric game ids, and Riot's match id is `{PLATFORM}_{gameId}`. So
 * the whole feature is one string concatenation plus the two invariants below:
 *
 * 1. **a game already stored is linked, not re-fetched** — the account loop is usually there first,
 *    and the budget (`§4.2`) is why that has to be a probe, not a detail call;
 * 2. **polling twice writes nothing new** — the same idempotency the writer has for matches, so a
 *    code can be checked every cycle without growing the table.
 *
 * And the degradation: a 403 means "we cannot query this code", which is a *value*, not a throw.
 */

let ctx: TestContext

const START_MS = 1795780800000
const GAME_ID = 7123456789
const MATCH_ID = `EUW1_${GAME_ID}`
const CODE = 'EUW1-CODE-1'

const PAYLOAD = (matchId: string) => ({
  metadata: { dataVersion: '2', matchId, participants: [] },
  info: {
    gameStartTimestamp: START_MS,
    gameEndTimestamp: START_MS + 1_800_000,
    gameDuration: 1800,
    gameId: Number(matchId.split('_')[1]),
    queueId: 0,
    mapId: 11,
    gameType: 'CUSTOM_GAME',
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

/** Our `RiotMatch`, as the account loop would have stored it. */
const storedMatch = (riotMatchId = MATCH_ID): RiotMatch => ({
  riotMatchId,
  platformId: 'EUW1',
  gameStartAt: new Date(START_MS),
  gameEndAt: new Date(START_MS + 1_800_000),
  durationSeconds: 1800,
  queueId: 0,
  mapId: 11,
  gameType: 'CUSTOM_GAME',
  gameVersion: '16.21.1.1',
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

const detailCalls = (riot: FakeRiotClient) =>
  riot.calls.filter((url) => url.includes('/match/v5/matches/') && !url.includes('by-puuid'))

async function seedTournament(): Promise<{ tournamentId: string; code: string }> {
  const userId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: userId })
  const tournamentId = crypto.randomUUID()

  await ctx.db.insert(tournaments).values({
    id: tournamentId,
    teamId,
    providerId: null,
    riotTournamentId: null,
    name: 'Prime League',
    platformId: 'euw1',
    kind: 'tournament',
    createdBy: userId,
    createdAt: new Date(),
  })
  await ctx.db.insert(tournamentCodes).values({
    code: CODE,
    tournamentId,
    platformId: 'euw1',
  })

  return { tournamentId, code: CODE }
}

function link(
  tournamentId: string,
  riot: FakeRiotClient,
  overrides: Partial<Parameters<typeof linkTournamentGames>[0]> = {},
) {
  return linkTournamentGames({
    db: ctx.db,
    riot,
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    tournamentId,
    code: CODE,
    now: new Date(START_MS),
    ...overrides,
  })
}

const fakeRiot = (gameIds: number[] = [GAME_ID]) =>
  createFakeRiotClient({
    tournamentGameIds: { body: gameIds },
    match: (matchId) => ({ body: PAYLOAD(matchId) }),
  })

const links = () => ctx.db.select().from(tournamentGames)
const codeRow = () => ctx.db.select().from(tournamentCodes).where(eq(tournamentCodes.code, CODE))

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('linkTournamentGames — a game the account loop already stored', () => {
  test('links it without spending a detail request', async () => {
    const { tournamentId } = await seedTournament()
    // the account loop got there first: the match and its ten participants already exist
    await storeRiotMatch(ctx.db, storedMatch(), { now: new Date(START_MS), raw: {} })

    const riot = fakeRiot()
    const result = await link(tournamentId, riot)

    expect(result).toEqual({ ok: true, linked: 1, alreadyLinked: 0, fetched: 0 })
    expect(detailCalls(riot)).toHaveLength(0)
    expect(await links()).toHaveLength(1)
  })
})

describe('linkTournamentGames — a game nobody has fetched yet', () => {
  test('fetches it once, stores the whole game, then links it', async () => {
    const { tournamentId } = await seedTournament()
    const riot = fakeRiot()

    const result = await link(tournamentId, riot)

    expect(result).toEqual({ ok: true, linked: 1, alreadyLinked: 0, fetched: 1 })
    expect(detailCalls(riot)).toHaveLength(1)

    // a tournament game is an ordinary match row — ten participants, no special case (§5.9)
    expect(await ctx.db.select().from(matches)).toHaveLength(1)
    expect(await ctx.db.select().from(matchParticipants)).toHaveLength(10)
    expect((await links())[0]?.tournamentCode).toBe(CODE)
  })
})

describe('linkTournamentGames — polling', () => {
  test('a second poll of the same code writes nothing new', async () => {
    const { tournamentId } = await seedTournament()
    await link(tournamentId, fakeRiot())

    const second = fakeRiot()
    const result = await link(tournamentId, second)

    expect(result).toEqual({ ok: true, linked: 0, alreadyLinked: 1, fetched: 0 })
    expect(await links()).toHaveLength(1)
    expect(detailCalls(second)).toHaveLength(0)
  })

  test('a code with no games yet links nothing and still records that we checked', async () => {
    const { tournamentId } = await seedTournament()

    const result = await link(
      tournamentId,
      createFakeRiotClient({ tournamentGameIds: { body: [] } }),
    )

    expect(result).toMatchObject({ ok: true, linked: 0 })
    expect(await links()).toHaveLength(0)
    // the check happened, so the next poll knows when it last looked
    expect((await codeRow())[0]?.lastCheckedAt).toBeInstanceOf(Date)
  })

  test('the newest game id is remembered, so a poll can tell there is nothing new', async () => {
    const { tournamentId } = await seedTournament()
    await link(tournamentId, fakeRiot([GAME_ID, GAME_ID + 1]))

    expect((await codeRow())[0]?.lastGameId).toBe(GAME_ID + 1)
  })
})

describe('linkTournamentGames — a code we cannot query', () => {
  test('403 is a value, and nothing is written', async () => {
    const { tournamentId } = await seedTournament()
    // no provider registered, or a development key: the expected state, not a crash
    const riot = createFakeRiotClient({ tournamentGameIds: { status: 403 } })

    const result = await link(tournamentId, riot)

    expect(result).toEqual({ ok: false, error: { kind: 'forbidden' } })
    expect(await links()).toHaveLength(0)
    // we did not check, so the code does not claim it was checked
    expect((await codeRow())[0]?.lastCheckedAt).toBeNull()
  })

  test('a 404 detail for one listed game does not lose the others', async () => {
    const { tournamentId } = await seedTournament()
    const riot = createFakeRiotClient({
      tournamentGameIds: { body: [GAME_ID, GAME_ID + 1] },
      match: (matchId) =>
        matchId === `EUW1_${GAME_ID + 1}` ? { status: 404 } : { body: PAYLOAD(matchId) },
    })

    const result = await link(tournamentId, riot)

    expect(result).toMatchObject({ ok: true, linked: 1, fetched: 1 })
    expect(await links()).toHaveLength(1)
  })
})

describe('linkTournamentGames — the id has to be built right', () => {
  test('the match prefix is Riot’s uppercase platform, whatever case we stored', async () => {
    const { tournamentId } = await seedTournament()
    const riot = fakeRiot()

    await link(tournamentId, riot)

    // 'euw1' is stored; Riot's match ids are `EUW1_7123456789`, so a lowercase prefix would 404
    expect(detailCalls(riot)[0]).toContain(`/matches/${MATCH_ID}`)
    expect(await ctx.db.select().from(matches)).toHaveLength(1)
  })

  test('a platform outside our list is refused before any request', async () => {
    const userId = await createUser(ctx)
    const teamId = await seedTeam(ctx, { createdBy: userId })
    const tournamentId = crypto.randomUUID()

    await ctx.db.insert(tournaments).values({
      id: tournamentId,
      teamId,
      name: 'Broken',
      platformId: 'mars1' as Platform,
      kind: 'tournament',
      createdAt: new Date(),
    })
    await ctx.db.insert(tournamentCodes).values({
      code: CODE,
      tournamentId,
      platformId: 'mars1',
    })

    const riot = fakeRiot()
    const result = await link(tournamentId, riot)

    expect(result).toEqual({ ok: false, error: { kind: 'bad_request' } })
    expect(riot.calls).toHaveLength(0)
  })
})
