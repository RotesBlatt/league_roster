import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { eq } from 'drizzle-orm'
import { tournamentCodes, tournaments } from '../../src/db/schema.ts'
import { createTournamentFromCode } from '../../src/lib/tournament-write.ts'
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
 * Ingesting a tournament code (match-history.md §4.7, §10.12).
 *
 * §10.12: minting our own codes can wait — **ingesting one the league handed out is the useful
 * half**. That is this function: a captain types a code, we ask Riot whether it exists, and the code
 * becomes the row that later polls for games.
 *
 * Two rules decide the shape:
 *
 * - **a code Riot does not know is refused** — a typo must not become a tournament that silently
 *   never produces games;
 * - **a code we cannot *ask* about is still stored**, because "our key cannot query codes yet" is our
 *   problem, not the captain's, and the row starts working the day the key does (§4.7 "degrade,
 *   never block").
 */

let ctx: TestContext

const CODE = 'EUW1-2b1a-4c3d'

type Seeded = { teamId: string; userId: string }

async function seedTeamWithCaptain(): Promise<Seeded> {
  const userId = await createUser(ctx)
  const teamId = await seedTeam(ctx, { createdBy: userId })
  await addMembership(ctx, { teamId, userId, role: 'captain' })

  return { teamId, userId }
}

function fakeRiot(overrides: Parameters<typeof createFakeRiotClient>[0] = {}): FakeRiotClient {
  return createFakeRiotClient({
    tournamentCode: { body: { tournamentCode: CODE, teamSize: 5 } },
    ...overrides,
  })
}

function ingest(
  seeded: Seeded,
  overrides: Partial<Parameters<typeof createTournamentFromCode>[0]> = {},
) {
  return createTournamentFromCode({
    db: ctx.db,
    riot: fakeRiot(),
    bucket: createTokenBucket({ capacity: 1_000, refillPerSecond: 1_000 }),
    teamId: seeded.teamId,
    createdBy: seeded.userId,
    code: CODE,
    kind: 'tournament',
    name: 'Prime League',
    platform: 'euw1' as Platform,
    ...overrides,
  })
}

const tournamentRows = () => ctx.db.select().from(tournaments)
const codeRows = () => ctx.db.select().from(tournamentCodes)

beforeEach(async () => {
  ctx = await createTestContext()
})

afterEach(async () => {
  await ctx.drop()
})

describe('createTournamentFromCode — the useful half', () => {
  test('a code Riot knows becomes a tournament and its code, with the captain’s label', async () => {
    const seeded = await seedTeamWithCaptain()

    const result = await ingest(seeded)

    expect(result).toMatchObject({ ok: true, verified: true })
    const [tournament] = await tournamentRows()
    expect(tournament).toMatchObject({
      teamId: seeded.teamId,
      name: 'Prime League',
      platformId: 'euw1',
      kind: 'tournament',
      createdBy: seeded.userId,
      // we did not mint it, so Riot's ids are honestly absent (§10.12)
      providerId: null,
      riotTournamentId: null,
    })
    expect((await codeRows())[0]).toMatchObject({ code: CODE, tournamentId: tournament?.id })
  })

  test('the label is the captain’s, and all three labels are allowed', async () => {
    const seeded = await seedTeamWithCaptain()

    for (const kind of ['tournament', 'scrim', 'practice'] as const) {
      const result = await ingest(seeded, { code: `${CODE}-${kind}`, kind })
      expect(result.ok).toBe(true)
    }
  })

  test('a label we do not have is refused before anything is written', async () => {
    const seeded = await seedTeamWithCaptain()

    const result = await ingest(seeded, { kind: 'ranked' as never })

    expect(result).toMatchObject({ ok: false, status: 422 })
    expect(await tournamentRows()).toHaveLength(0)
  })
})

describe('createTournamentFromCode — what is refused', () => {
  test('a code Riot does not know is a 422, because a typo must not become a tournament', async () => {
    const seeded = await seedTeamWithCaptain()

    const result = await ingest(seeded, {
      riot: createFakeRiotClient({ tournamentCode: { status: 404 } }),
    })

    expect(result).toMatchObject({ ok: false, status: 422 })
    expect(await tournamentRows()).toHaveLength(0)
  })

  test('a blank code is refused without asking Riot at all', async () => {
    const seeded = await seedTeamWithCaptain()
    const riot = fakeRiot()

    const result = await ingest(seeded, { code: '   ', riot })

    expect(result).toMatchObject({ ok: false, status: 422 })
    expect(riot.calls).toHaveLength(0)
  })

  test('the same code twice is a 409 — one code, one tournament', async () => {
    const seeded = await seedTeamWithCaptain()
    await ingest(seeded)

    const result = await ingest(seeded, { name: 'Second try' })

    expect(result).toMatchObject({ ok: false, status: 409 })
    expect(await tournamentRows()).toHaveLength(1)
  })

  test('an unknown platform is refused before any request', async () => {
    const seeded = await seedTeamWithCaptain()
    const riot = fakeRiot()

    const result = await ingest(seeded, { platform: 'mars1' as Platform, riot })

    expect(result).toMatchObject({ ok: false, status: 422 })
    expect(riot.calls).toHaveLength(0)
  })
})

describe('createTournamentFromCode — degrade, never block', () => {
  test('a code we cannot query is still stored, and says it is unverified', async () => {
    const seeded = await seedTeamWithCaptain()

    // no provider registered, or a development key: our problem, not the captain's
    const result = await ingest(seeded, {
      riot: createFakeRiotClient({ tournamentCode: { status: 403 } }),
    })

    expect(result).toMatchObject({ ok: true, verified: false })
    expect(await tournamentRows()).toHaveLength(1)
    expect((await codeRows())[0]?.code).toBe(CODE)
  })

  test('an outage is not a refusal either', async () => {
    const seeded = await seedTeamWithCaptain()

    const result = await ingest(seeded, {
      riot: createFakeRiotClient({ tournamentCode: { status: 503 } }),
    })

    expect(result).toMatchObject({ ok: true, verified: false })
    expect(await codeRows()).toHaveLength(1)
  })
})

describe('createTournamentFromCode — the code belongs to one team', () => {
  test('two teams cannot claim the same code', async () => {
    const first = await seedTeamWithCaptain()
    const second = await seedTeamWithCaptain()

    await ingest(first)
    const result = await ingest(second)

    expect(result).toMatchObject({ ok: false, status: 409 })
    const rows = await codeRows()
    expect(rows).toHaveLength(1)
    expect(
      await ctx.db.select().from(tournaments).where(eq(tournaments.teamId, second.teamId)),
    ).toHaveLength(0)
  })
})
