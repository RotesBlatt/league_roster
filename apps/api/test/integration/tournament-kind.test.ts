import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform, TournamentKind } from '@lol/shared'
import { eq } from 'drizzle-orm'
import {
  matchAnnotations,
  matches,
  riotAccounts,
  tournamentCodes,
  tournamentGames,
  tournaments,
} from '../../src/db/schema.ts'
import { readGames } from '../../src/lib/match-read.ts'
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
 * What a **linked** tournament game is called (match-history.md §6, §8.1).
 *
 * The precedence is `tournament.kind → annotation.taggedKind → classifyQueue → 'other'`. Until the
 * link existed the last two were all the read had, so a tournament game — a custom lobby, queue id 0
 * — read as *Custom*, which is the one thing §6 says it must never be.
 *
 * Two halves, and testing only one is how they drift apart (§8.1): the **row's kind** and the
 * **scope filter**. A page showing "Tournament" next to a `?scope=tournament` list that omits the
 * game is the half-applied filter the doc calls a data bug.
 */

let ctx: TestContext

const START_MS = 1795780800000

/** A custom lobby: queue 0, `CUSTOM_GAME` — exactly what a tournament game looks like to Riot. */
const CUSTOM_GAME: RiotMatch = {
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

type Fixture = { teamId: string; tournamentId: string; code: string; matchId: string }

/** A team with one member (and their account in that game), plus a stored custom game. */
async function seed(): Promise<Fixture> {
  const userId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: userId })
  await addMembership(ctx, { teamId, userId })

  await ctx.db.insert(riotAccounts).values({
    id: crypto.randomUUID(),
    userId,
    gameName: 'Test',
    tagLine: 'EUW',
    platform: 'euw1' as Platform,
    puuid: 'puuid-1',
    createdAt: new Date(),
  })

  await storeRiotMatch(ctx.db, CUSTOM_GAME, { now: new Date(START_MS), raw: {} })

  const tournamentId = crypto.randomUUID()
  const code = `EUW1-${tournamentId.slice(0, 8)}`

  await ctx.db.insert(tournaments).values({
    id: tournamentId,
    teamId,
    name: 'Prime League',
    platformId: 'euw1',
    kind: 'tournament',
    createdAt: new Date(),
  })
  await ctx.db.insert(tournamentCodes).values({ code, tournamentId, platformId: 'euw1' })

  return { teamId, tournamentId, code, matchId: '' }
}

/** The one stored match's id — these fixtures hold exactly one game. */
async function onlyMatchId(): Promise<string> {
  const [row] = await ctx.db.select({ id: matches.id }).from(matches)
  if (row === undefined) throw new Error('expected a stored match')
  return row.id
}

async function link(fixture: Fixture, kind?: TournamentKind): Promise<void> {
  if (kind !== undefined) {
    await ctx.db.update(tournaments).set({ kind }).where(eq(tournaments.id, fixture.tournamentId))
  }

  await ctx.db.insert(tournamentGames).values({
    tournamentId: fixture.tournamentId,
    matchId: await onlyMatchId(),
    tournamentCode: fixture.code,
  })
}

const games = (teamId: string, scope: Parameters<typeof readGames>[1]['scope'] = 'all') =>
  readGames(ctx.db, { teamId, scope, cursor: null, limit: 20 })

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('a linked tournament game reads as its tournament’s kind', () => {
  test('a custom lobby linked to a tournament is a Tournament, not a Custom', async () => {
    const fixture = await seed()
    await link(fixture)

    const page = await games(fixture.teamId)
    expect(page.games.map((game) => game.kind)).toEqual(['tournament'])
  })

  test('the scope filter agrees with the row — ?scope=tournament finds it', async () => {
    const fixture = await seed()
    await link(fixture)

    expect((await games(fixture.teamId, 'tournament')).games).toHaveLength(1)
    // and it is no longer a custom game, so the custom scope must not claim it
    expect((await games(fixture.teamId, 'custom')).games).toHaveLength(0)
  })

  test('a practice block is a scrim, and both labels come from the same place', async () => {
    const fixture = await seed()
    await link(fixture, 'practice')

    expect((await games(fixture.teamId)).games[0]?.kind).toBe('scrim')
    expect((await games(fixture.teamId, 'scrim')).games).toHaveLength(1)
  })

  test('the tournament outranks a re-tag — the membership fact sits on top (§6)', async () => {
    const fixture = await seed()
    await link(fixture)
    await ctx.db.insert(matchAnnotations).values({
      matchId: await onlyMatchId(),
      teamId: fixture.teamId,
      taggedKind: 'custom',
      updatedAt: new Date(),
    })

    expect((await games(fixture.teamId)).games[0]?.kind).toBe('tournament')
    expect((await games(fixture.teamId, 'tournament')).games).toHaveLength(1)
  })

  test('an unlinked custom game stays Custom — the link is what says tournament', async () => {
    const fixture = await seed()

    expect((await games(fixture.teamId)).games[0]?.kind).toBe('custom')
    expect((await games(fixture.teamId, 'custom')).games).toHaveLength(1)
  })

  test('another team’s tournament does not relabel this team’s game', async () => {
    const fixture = await seed()
    await link(fixture)

    const stranger = await createUser(ctx)
    const otherTeam = await seedTeam(ctx, { createdBy: stranger })
    const otherTournament = crypto.randomUUID()
    await ctx.db.insert(tournaments).values({
      id: otherTournament,
      teamId: otherTeam,
      name: 'Someone else',
      platformId: 'euw1',
      kind: 'tournament',
      createdAt: new Date(),
    })
    await ctx.db.insert(tournamentCodes).values({
      code: 'EUW1-OTHER',
      tournamentId: otherTournament,
      platformId: 'euw1',
    })
    await ctx.db.insert(tournamentGames).values({
      tournamentId: otherTournament,
      matchId: await onlyMatchId(),
      tournamentCode: 'EUW1-OTHER',
    })

    // our game is linked to our tournament, so nothing changes — the point is that a second link
    // must not multiply the page row or steal the label
    const page = await games(fixture.teamId)
    expect(page.games).toHaveLength(1)
    expect(page.games[0]?.kind).toBe('tournament')

    // and the stranger's team sees it as their own tournament too, from their own link
    const theirs = await readGames(ctx.db, {
      teamId: otherTeam,
      scope: 'all',
      cursor: null,
      limit: 20,
    })
    // they have no accounts in the game, so it is not their row at all
    expect(theirs.games).toHaveLength(0)
  })
})
