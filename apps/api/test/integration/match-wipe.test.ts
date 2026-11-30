import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import {
  accountSyncs,
  matchAnnotations,
  matchBackfillAccounts,
  matchBackfills,
  matches,
  matchParticipants,
  matchRaw,
  matchRefreshes,
  matchSkips,
  riotAccounts,
  tournamentCodes,
  tournamentGames,
  tournaments,
} from '../../src/db/schema.ts'
import { wipeMatches } from '../../src/lib/match-wipe.ts'
import { storeRiotMatch } from '../../src/lib/riot-match-write.ts'
import type { RiotMatch } from '../../src/riot/mappers.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * `wipeMatches` — "delete the games, keep the team" (behind `bun run db:wipe:matches`).
 *
 * The line it draws is the delicate part, and each case below is one side of it:
 *
 * **Goes**, because it is a fact *about a game*: the match, its participants, its payload, a team's
 * note on it, the tournament link, and a `match_skip` row — that last one is keyed by Riot's id with
 * no foreign key, so leaving it behind would permanently suppress the re-fetch of a game that no
 * longer exists. Backfill progress goes too: "20 games per account, done" over an empty `match` table
 * is a flag that makes the very next backfill a no-op, which is precisely the trap a fresh start is
 * meant to escape.
 *
 * **Stays**, because it is not about a game: teams, members, accounts, tournaments, their codes, the
 * per-account sync cursor and the manual-refresh cooldown. Deleting a team because somebody wanted a
 * clean dataset would be a data loss this script must never cause — and a kept cursor is harmless,
 * because the captain's backfill walks with `since: null` and ignores it.
 */
let ctx: TestContext

const START = new Date('2026-11-27T12:00:00Z')
const RIOT_MATCH_ID = 'EUW1_7123456789'

/** Our shape, built directly — the writer takes `RiotMatch`, never a Riot payload. */
const match = (riotMatchId: string): RiotMatch => ({
  riotMatchId,
  platformId: 'EUW1',
  gameStartAt: START,
  gameEndAt: new Date(START.getTime() + 1_800_000),
  durationSeconds: 1800,
  queueId: 440,
  mapId: 11,
  gameType: 'MATCHED_GAME',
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

let teamId: string
let userId: string
let accountId: string

beforeEach(async () => {
  ctx = await createTestContext()

  userId = await createUser(ctx, { name: 'Wipe Owner' })
  teamId = await seedTeam(ctx, { createdBy: userId })
  await addMembership(ctx, { teamId, userId, role: 'captain' })

  accountId = crypto.randomUUID()
  await ctx.db.insert(riotAccounts).values({
    id: accountId,
    userId,
    gameName: 'Wipe',
    tagLine: 'EUW',
    puuid: 'puuid-1',
    createdAt: START,
  })
})

afterEach(async () => {
  await ctx.drop()
})

/** Everything a team's dataset is made of, so the wipe has something real to take apart. */
async function seedGames(): Promise<{ riotMatchRowId: string; tournamentId: string }> {
  await storeRiotMatch(ctx.db, match(RIOT_MATCH_ID), {
    now: START,
    raw: { metadata: { matchId: RIOT_MATCH_ID }, info: { queueId: 440 } },
  })

  // a hand-entered scrim: a game too, and it must go with the rest
  await ctx.db.insert(matches).values({
    id: 'manual-1',
    source: 'manual',
    gameStartAt: START,
    createdByTeamId: teamId,
    createdBy: userId,
  })

  const [riot] = await ctx.db.select().from(matches).where(eq(matches.riotMatchId, RIOT_MATCH_ID))
  if (riot === undefined) throw new Error('fixture: the Riot game was not stored')

  // a team's note on that game
  await ctx.db.insert(matchAnnotations).values({
    matchId: riot.id,
    teamId,
    note: 'blue side draft was terrible',
    updatedAt: START,
  })

  // a tournament, one of its codes, and the exact link to that game
  const tournamentId = crypto.randomUUID()
  await ctx.db.insert(tournaments).values({
    id: tournamentId,
    teamId,
    name: 'Wipe Cup',
    platformId: 'euw1',
    kind: 'tournament',
    createdAt: START,
  })
  const code = `EUW1-${tournamentId.slice(0, 8)}`
  await ctx.db.insert(tournamentCodes).values({ code, tournamentId, platformId: 'euw1' })
  await ctx.db.insert(tournamentGames).values({
    tournamentId,
    matchId: riot.id,
    tournamentCode: code,
  })

  // a game Riot listed but never served: keyed by Riot's id, no foreign key to `match`
  await ctx.db.insert(matchSkips).values({
    matchId: 'EUW1_9999999999',
    reason: 'not_found',
    attempts: 1,
    lastAttemptAt: START,
  })

  // backfill progress — "20 per account, done"
  await ctx.db.insert(matchBackfills).values({ teamId, games: 20, requestedBy: userId })
  await ctx.db.insert(matchBackfillAccounts).values({
    teamId,
    riotAccountId: accountId,
    doneAt: START,
  })

  // surrounding state that must survive
  await ctx.db.insert(accountSyncs).values({
    riotAccountId: accountId,
    newestMatchStartAt: START,
  })
  await ctx.db.insert(matchRefreshes).values({
    teamId,
    lastManualRefreshAt: START,
    lastOutcome: 'ok',
  })

  return { riotMatchRowId: riot.id, tournamentId }
}

/** Table sizes read back after the wipe — the assertion is zero for every one of these. */
const games = async () => ({
  matches: (await ctx.db.select().from(matches)).length,
  participants: (await ctx.db.select().from(matchParticipants)).length,
  payloads: (await ctx.db.select().from(matchRaw)).length,
  annotations: (await ctx.db.select().from(matchAnnotations)).length,
  tournamentGames: (await ctx.db.select().from(tournamentGames)).length,
  skips: (await ctx.db.select().from(matchSkips)).length,
  backfills: (await ctx.db.select().from(matchBackfills)).length,
  backfillAccounts: (await ctx.db.select().from(matchBackfillAccounts)).length,
})

describe('wipeMatches', () => {
  test('deletes every game fact and reports what it took', async () => {
    await seedGames()
    // the fixture really did fill the tables, so a zero afterwards means the wipe did it
    expect(await games()).toEqual({
      matches: 2,
      participants: 10,
      payloads: 1,
      annotations: 1,
      tournamentGames: 1,
      skips: 1,
      backfills: 1,
      backfillAccounts: 1,
    })

    const counts = await wipeMatches(ctx.db)

    expect(counts).toEqual({
      matches: 2,
      participants: 10,
      payloads: 1,
      annotations: 1,
      tournamentGames: 1,
      skips: 1,
      backfills: 1,
      backfillAccounts: 1,
    })
    expect(await games()).toEqual({
      matches: 0,
      participants: 0,
      payloads: 0,
      annotations: 0,
      tournamentGames: 0,
      skips: 0,
      backfills: 0,
      backfillAccounts: 0,
    })
  })

  test('keeps the team, the accounts, the tournament and the sync state', async () => {
    await seedGames()
    await wipeMatches(ctx.db)

    // a team is not a game: wiping the dataset must not cost anybody their membership
    expect(await ctx.db.select().from(riotAccounts)).toHaveLength(1)
    expect(await ctx.db.select().from(tournaments)).toHaveLength(1)
    expect(await ctx.db.select().from(tournamentCodes)).toHaveLength(1)
    // the cursor is harmless to keep — backfill walks with `since: null` and ignores it
    expect(await ctx.db.select().from(accountSyncs)).toHaveLength(1)
    expect(await ctx.db.select().from(matchRefreshes)).toHaveLength(1)
  })

  test('a second wipe is a no-op of zeros, not an error', async () => {
    await seedGames()
    await wipeMatches(ctx.db)

    expect(await wipeMatches(ctx.db)).toEqual({
      matches: 0,
      participants: 0,
      payloads: 0,
      annotations: 0,
      tournamentGames: 0,
      skips: 0,
      backfills: 0,
      backfillAccounts: 0,
    })
  })
})
