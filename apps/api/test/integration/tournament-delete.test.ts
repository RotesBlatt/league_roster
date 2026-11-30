import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { matches, tournamentCodes, tournamentGames, tournaments } from '../../src/db/schema.ts'
import { storeRiotMatch } from '../../src/lib/riot-match-write.ts'
import { deleteTournamentCode } from '../../src/lib/tournament-write.ts'
import type { RiotMatch } from '../../src/riot/mappers.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * Deleting a tournament code (match-history.md §4.7).
 *
 * Codes get pasted wrong, and a wrong label corrupts stats for the whole team — so a member must be
 * able to undo one. The rule that matters is what deletion **does not** touch:
 *
 * - **the games stay.** A `match` belongs to Riot (§5.2); removing the link only means the game falls
 *   back to its own queue id (`classifyQueue`), i.e. it stops being called "Tournament".
 * - **only that code's links go.** A series can span several codes, and deleting one must not unlink
 *   the games the others produced.
 * - **an emptied tournament goes with it**, so the list does not accumulate shells nobody can use.
 */

let ctx: TestContext

const START_MS = 1795780800000

const GAME: RiotMatch = {
  riotMatchId: 'EUW1_7123456789',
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
}

type Fixture = { teamId: string; tournamentId: string; codes: string[] }

/**
 * A team whose tournament holds `codes`, **each with its own game**.
 *
 * One game per code is not a shortcut: `tournament_game`'s PK is `(tournamentId, matchId)`, and a
 * match is played on exactly one code — so the same game cannot be linked by two of a tournament's
 * codes, and a fixture that tried would be testing a state the schema forbids.
 */
async function seed(codes: string[] = ['EUW1-CODE-1']): Promise<Fixture> {
  const userId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: userId })
  await addMembership(ctx, { teamId, userId })

  const tournamentId = crypto.randomUUID()
  await ctx.db.insert(tournaments).values({
    id: tournamentId,
    teamId,
    name: 'Prime League',
    platformId: 'euw1',
    kind: 'tournament',
    createdAt: new Date(),
  })

  for (const [index, code] of codes.entries()) {
    const riotMatchId = `EUW1_${7123456789 + index}`
    await storeRiotMatch(ctx.db, { ...GAME, riotMatchId }, { now: new Date(START_MS), raw: {} })
    const [match] = await ctx.db
      .select({ id: matches.id })
      .from(matches)
      .where(eq(matches.riotMatchId, riotMatchId))

    await ctx.db.insert(tournamentCodes).values({ code, tournamentId, platformId: 'euw1' })
    await ctx.db.insert(tournamentGames).values({
      tournamentId,
      matchId: match?.id ?? '',
      tournamentCode: code,
    })
  }

  return { teamId, tournamentId, codes }
}

const codeRows = () => ctx.db.select().from(tournamentCodes)
const linkRows = () => ctx.db.select().from(tournamentGames)
const tournamentRows = () => ctx.db.select().from(tournaments)

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('deleteTournamentCode', () => {
  test('removes the code and its link, and leaves the game alone', async () => {
    const fixture = await seed()

    const result = await deleteTournamentCode({
      db: ctx.db,
      teamId: fixture.teamId,
      code: 'EUW1-CODE-1',
    })

    expect(result).toMatchObject({ ok: true, unlinkedGames: 1, removedTournament: true })
    expect(await codeRows()).toHaveLength(0)
    expect(await linkRows()).toHaveLength(0)
    // the game belongs to Riot, not to our bookkeeping (§5.2) — it falls back to Custom, not away
    expect(await ctx.db.select().from(matches)).toHaveLength(1)
  })

  test('the last code takes the emptied tournament with it', async () => {
    const fixture = await seed()

    await deleteTournamentCode({ db: ctx.db, teamId: fixture.teamId, code: 'EUW1-CODE-1' })

    expect(await tournamentRows()).toHaveLength(0)
  })

  test('a tournament with another code survives, and that code keeps its link', async () => {
    const fixture = await seed(['EUW1-CODE-1', 'EUW1-CODE-2'])

    const result = await deleteTournamentCode({
      db: ctx.db,
      teamId: fixture.teamId,
      code: 'EUW1-CODE-1',
    })

    expect(result).toMatchObject({ ok: true, removedTournament: false })
    expect(await tournamentRows()).toHaveLength(1)
    expect((await codeRows()).map((row) => row.code)).toEqual(['EUW1-CODE-2'])
    // only the deleted code's link is gone
    expect(await linkRows()).toHaveLength(1)
    expect((await linkRows())[0]?.tournamentCode).toBe('EUW1-CODE-2')
    // both games are still here — only one lost its label
    expect(await ctx.db.select().from(matches)).toHaveLength(2)
  })

  test('another team’s code is not found — no cross-team deletion', async () => {
    const mine = await seed()
    const theirs = await seed(['EUW1-THEIRS'])

    const result = await deleteTournamentCode({
      db: ctx.db,
      teamId: mine.teamId,
      code: 'EUW1-THEIRS',
    })

    expect(result).toEqual({ ok: false, message: 'No such code' })
    expect(await codeRows()).toHaveLength(2)
    // and their tournament is untouched
    expect(
      await ctx.db.select().from(tournaments).where(eq(tournaments.teamId, theirs.teamId)),
    ).toHaveLength(1)
  })

  test('an unknown code is not found', async () => {
    const fixture = await seed()

    expect(
      await deleteTournamentCode({ db: ctx.db, teamId: fixture.teamId, code: 'nope' }),
    ).toEqual({
      ok: false,
      message: 'No such code',
    })
  })
})

describe('deleteTournamentCode — what the caller is told', () => {
  test('it reports how many games lost their label, so the UI can warn first', async () => {
    const fixture = await seed(['EUW1-CODE-1'])

    const result = await deleteTournamentCode({
      db: ctx.db,
      teamId: fixture.teamId,
      code: 'EUW1-CODE-1',
    })

    expect(result.ok && result.unlinkedGames).toBe(1)
    expect(fixture.tournamentId).toBeTruthy()
  })
})
