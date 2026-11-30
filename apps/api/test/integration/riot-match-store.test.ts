import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { matchAnnotations, matches, matchParticipants, matchRaw } from '../../src/db/schema.ts'
import { hasRiotMatch, storeRiotMatch } from '../../src/lib/riot-match-write.ts'
import type { RiotMatch } from '../../src/riot/mappers.ts'
import type { RiotMatchPayload } from '../../src/riot/wire.ts'
import {
  addMembership,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
} from './helpers.ts'

/**
 * `storeRiotMatch` — the Riot writer into the fact table (match-history.md §4.4, §5.1, §5.5).
 *
 * Three properties, and each one fails against a naive implementation:
 *
 * 1. **one match row, ten participant rows** — not one row per account that saw the game;
 * 2. **storing the same game twice writes nothing** — the loop must be safe to re-run after a crash,
 *    and `ON CONFLICT DO NOTHING` is the guarantee while the existence probe is the optimization;
 * 3. **the sync cannot reach `match_annotation`** — a re-tag or a note survives every re-store,
 *    because the write path never names that table (§5.5).
 */

let ctx: TestContext

const START = new Date('2026-11-27T12:00:00Z')
const FETCHED_AT = new Date('2026-11-27T12:05:00Z')

/** Our shape, built directly: this seam takes `RiotMatch`, never a Riot payload. */
const match = (overrides: Partial<RiotMatch> = {}): RiotMatch => ({
  riotMatchId: 'EUW1_7123456789',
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
  ...overrides,
})

/**
 * A body shaped like the archive, carrying fields the *narrowing* deliberately drops: `challenges`
 * and `champLevel` are exactly what `parseMatch` refuses to turn into columns (§5).
 */
const payload = () => ({
  metadata: { matchId: 'EUW1_7123456789' },
  info: {
    queueId: 440,
    participants: [{ puuid: 'puuid-1', challenges: { abilityUses: 42 }, champLevel: 16 }],
  },
})

const store = (value: RiotMatch = match(), raw: unknown = payload()) =>
  storeRiotMatch(ctx.db, value, { now: FETCHED_AT, raw })

const allMatches = () => ctx.db.select().from(matches)
const allParticipants = () => ctx.db.select().from(matchParticipants)
const allRaw = () => ctx.db.select().from(matchRaw)

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('storeRiotMatch — one game is one game', () => {
  test('one match row and all ten participants, ours and theirs', async () => {
    expect(await store()).toEqual({ created: true, ignored: null })

    const rows = await allMatches()
    expect(rows).toHaveLength(1)

    const [row] = rows
    expect(row?.source).toBe('riot')
    expect(row?.riotMatchId).toBe('EUW1_7123456789')
    expect(row?.platformId).toBe('EUW1')
    expect(row?.queueId).toBe(440)
    expect(row?.gameType).toBe('MATCHED_GAME')
    expect(row?.gameVersion).toBe('16.21.1.1')
    expect(row?.durationSeconds).toBe(1800)
    expect(row?.gameStartAt.toISOString()).toBe('2026-11-27T12:00:00.000Z')
    expect(row?.fetchedAt?.toISOString()).toBe(FETCHED_AT.toISOString())
    // a Riot row has no author — nobody typed it in
    expect(row?.createdBy).toBeNull()
    expect(row?.createdByTeamId).toBeNull()

    const participants = await allParticipants()
    expect(participants).toHaveLength(10)

    const ours = participants.filter((p) => p.side === 100)
    const theirs = participants.filter((p) => p.side === 200)
    expect(ours).toHaveLength(5)
    expect(theirs).toHaveLength(5)
    expect(ours.map((p) => p.slot).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5])
    expect(theirs.map((p) => p.slot).sort((a, b) => a - b)).toEqual([6, 7, 8, 9, 10])

    // the column set: what Riot gave us, and `userId` empty because a Riot row names a puuid
    expect(ours[0]).toMatchObject({
      matchId: row?.id,
      puuid: 'puuid-1',
      userId: null,
      championId: 101,
      teamPosition: 'MIDDLE',
      win: true,
      kills: 1,
      deaths: 1,
      assists: 2,
      cs: 104,
      goldEarned: 10_000,
      visionScore: 20,
    })
    expect(theirs[0]?.win).toBe(false)
  })

  test('storing the same game again writes nothing and says so', async () => {
    expect(await store()).toEqual({ created: true, ignored: null })
    expect(await store()).toEqual({ created: false, ignored: null })

    expect(await allMatches()).toHaveLength(1)
    expect(await allParticipants()).toHaveLength(10)
    // the archive follows the game: a second write must not add a second payload
    expect(await allRaw()).toHaveLength(1)
  })

  test('archives the verbatim payload beside the derived rows (§5)', async () => {
    const raw = payload()
    await store(match(), raw)

    const [stored] = await allMatches()
    const rows = await allRaw()
    expect(rows).toHaveLength(1)

    const [row] = rows
    // keyed by *our* match id, which is what a read joins on
    expect(row?.matchId).toBe(stored?.id)
    expect(row?.payloadVersion).toBe(1)
    expect(row?.fetchedAt.toISOString()).toBe(FETCHED_AT.toISOString())
    // the body as it arrived, compared **deeply**: jsonb keeps the semantics, not the byte order
    // (Postgres reorders object keys by length, then bytes), so a payload hash cannot live here
    expect(row?.payload).toEqual(raw as RiotMatchPayload)
    expect(row?.payload.info.participants[0]?.challenges).toEqual({ abilityUses: 42 })
    expect(row?.payload.info.participants[0]?.champLevel).toBe(16)
  })

  test('a different game is its own row — the conflict clause is on the Riot id only', async () => {
    await store()
    await store(match({ riotMatchId: 'EUW1_7123456790' }))

    expect(await allMatches()).toHaveLength(2)
    expect(await allParticipants()).toHaveLength(20)
  })
})

describe('storeRiotMatch — what the sync may not touch', () => {
  test('a note and a re-tag survive a re-store (§5.5)', async () => {
    const userId = await createUser(ctx)
    const teamId = await seedTeam(ctx, { createdBy: userId })
    await addMembership(ctx, { teamId, userId, role: 'captain' })

    await store()
    const [row] = await allMatches()
    if (row === undefined) throw new Error('expected the match to be stored')

    await ctx.db.insert(matchAnnotations).values({
      matchId: row.id,
      teamId,
      note: 'our blue side draft was terrible',
      taggedKind: 'tournament',
      updatedBy: userId,
      updatedAt: FETCHED_AT,
    })

    // the loop runs again over a window containing this match
    expect(await store()).toEqual({ created: false, ignored: null })

    const annotations = await ctx.db
      .select()
      .from(matchAnnotations)
      .where(eq(matchAnnotations.matchId, row.id))
    expect(annotations).toHaveLength(1)
    expect(annotations[0]?.note).toBe('our blue side draft was terrible')
    expect(annotations[0]?.taggedKind).toBe('tournament')
  })

  test('a manual row is invisible to this writer — it filters on nothing and writes nothing (§5.8)', async () => {
    // a hand-entered scrim, with no Riot id at all
    await ctx.db.insert(matches).values({
      id: 'manual-1',
      source: 'manual',
      gameStartAt: START,
    })

    await store()

    const rows = await allMatches()
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.id === 'manual-1')?.source).toBe('manual')
    expect(rows.find((row) => row.id === 'manual-1')?.riotMatchId).toBeNull()
  })
})

describe('hasRiotMatch — the probe that pays for the budget', () => {
  test('true for a game we hold, false for one we do not', async () => {
    expect(await hasRiotMatch(ctx.db, 'EUW1_7123456789')).toBe(false)

    await store()

    expect(await hasRiotMatch(ctx.db, 'EUW1_7123456789')).toBe(true)
    expect(await hasRiotMatch(ctx.db, 'EUW1_0000000000')).toBe(false)
  })

  test('writes nothing — the loop asks this before it spends a request', async () => {
    await hasRiotMatch(ctx.db, 'EUW1_7123456789')
    await hasRiotMatch(ctx.db, 'EUW1_7123456789')

    expect(await allMatches()).toHaveLength(0)
    expect(await allParticipants()).toHaveLength(0)
  })

  test('a manual row never answers for a Riot id — it has none, so a sync cannot mistake it', async () => {
    await ctx.db.insert(matches).values({
      id: 'manual-1',
      source: 'manual',
      gameStartAt: START,
    })

    expect(await hasRiotMatch(ctx.db, 'manual-1')).toBe(false)
  })
})
