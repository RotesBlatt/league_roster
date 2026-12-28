import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  createFakeRiotClient,
  type FakeRiotClient,
  type FakeRiotOptions,
} from '../../src/riot/client.ts'
import { createThrottle, type ThrottleOptions } from '../../src/riot/throttle.ts'
import {
  createSessionCookie,
  createTestApp,
  createTestContext,
  createUser,
  type TestContext,
  type TestServer,
} from './helpers.ts'

/**
 * What a save writes (riot-api.md §5): the server re-resolves, stores what Riot said, and refuses
 * to fall over when Riot cannot answer. "Unverified" is a row, not a failure — and the client's
 * claims (`puuid`, rank) are never read.
 */
let ctx: TestContext

const ACCOUNT = { puuid: 'PUUID-1', gameName: 'Canonical Name', tagLine: 'EUW' }
const SUMMONER = { summonerLevel: 512, profileIconId: 4568 }
const LEAGUE = [
  { queueType: 'RANKED_SOLO_5x5', tier: 'GOLD', rank: 'II', leaguePoints: 45 },
  { queueType: 'RANKED_FLEX_SR', tier: 'CHALLENGER', rank: 'I', leaguePoints: 300 },
  { queueType: 'RANKED_PREMADE_5x5', tier: 'PLATINUM', rank: 'IV', leaguePoints: 96 },
]

const typed = { gameName: 'typed name', tagLine: 'EUW' }

type Account = {
  id: string
  gameName: string
  tagLine: string
  platform: string
  isMain: boolean
  verifiedAt: number | null
  fetchedAt: number | null
  summonerLevel: number | null
  profileIconId: number | null
  ranks: { solo: unknown; flex: unknown; ranked5: unknown }
}

type Harness = {
  riot: FakeRiotClient
  server: TestServer
  add: (input?: unknown) => Promise<{ status: number; body: unknown; calls: string[] }>
  list: () => Promise<Account[]>
}

/** A fresh player per test, so the per-user unique index cannot make tests order-dependent. */
async function withApp<T>(
  fake: FakeRiotOptions,
  fn: (app: Harness) => Promise<T>,
  throttle: ThrottleOptions = {},
): Promise<T> {
  const riot = createFakeRiotClient(fake)
  const server = createTestApp(ctx, { riot, riotThrottle: createThrottle(throttle) })
  const cookie = await createSessionCookie(ctx, await createUser(ctx, {}))

  const add = async (input: unknown = typed) => {
    const response = await server.call('/api/me/riot-accounts', {
      method: 'POST',
      body: input,
      cookie,
    })
    return {
      status: response.status,
      body: await response.json().catch(() => null),
      calls: riot.calls,
    }
  }

  const list = async () =>
    (await (await server.call('/api/me/riot-accounts', { cookie })).json()) as Account[]

  try {
    return await fn({ riot, server, add, list })
  } finally {
    server.close()
  }
}

const fullFake = (): FakeRiotOptions => ({
  account: { body: ACCOUNT },
  summoner: { body: SUMMONER },
  league: { body: LEAGUE },
})

beforeAll(async () => {
  ctx = await createTestContext()
})

afterAll(async () => {
  await ctx.drop()
})

describe('POST /api/me/riot-accounts writes what Riot said', () => {
  test('a full lookup stores the canonical label, the puuid and both ranks, and verifies', async () => {
    await withApp(fullFake(), async ({ add, list }) => {
      const saved = await add()

      expect(saved.status).toBe(200)
      expect(saved.calls).toHaveLength(3)

      const [row] = await list()
      expect(row).toMatchObject({
        // Riot's label, not the one the client typed: that is how a rename lands here
        gameName: 'Canonical Name',
        tagLine: 'EUW',
        platform: 'euw1',
        summonerLevel: 512,
        profileIconId: 4568,
        // Master and above have no division, so the DTO says null instead of Riot's "I"
        ranks: {
          solo: { tier: 'GOLD', division: 'II', lp: 45 },
          flex: { tier: 'CHALLENGER', division: null, lp: 300 },
          ranked5: { tier: 'PLATINUM', division: 'IV', lp: 96 },
        },
      })
      expect(row?.verifiedAt).toBeNumber()
      expect(row?.fetchedAt).toBeNumber()
    })
  })

  test('the client’s puuid and rank are ignored — only Riot’s answer is written', async () => {
    await withApp(fullFake(), async ({ add, list }) => {
      await add({ ...typed, puuid: 'CLIENT-CLAIMED', soloTier: 'DIAMOND', verifiedAt: 1 })

      const [row] = await list()
      expect(row).toMatchObject({ ranks: { solo: { tier: 'GOLD', division: 'II', lp: 45 } } })
    })
  })

  test('a dead key refuses the save — a row without a puuid no longer exists', async () => {
    await withApp({ account: { status: 403 } }, async ({ add, list }) => {
      const refused = await add()

      expect(refused.status).toBe(503)
      expect(refused.body).toMatchObject({
        message: 'Riot check is unavailable — try again in a moment',
      })
      expect(await list()).toEqual([])
    })
  })

  test('a partial lookup keeps the data it got and stays unverified', async () => {
    await withApp(
      { account: { body: ACCOUNT }, summoner: { status: 403 }, league: { body: LEAGUE } },
      async ({ add, list }) => {
        expect((await add()).status).toBe(200)

        const [row] = await list()
        expect(row?.verifiedAt).toBeNull()
        expect(row?.fetchedAt).toBeNumber()
        expect(row?.summonerLevel).toBeNull()
        expect(row).toMatchObject({ ranks: { solo: { tier: 'GOLD', division: 'II', lp: 45 } } })
      },
    )
  })

  test('a Riot ID that does not exist is refused, not stored as unverified', async () => {
    await withApp({ account: { status: 404 } }, async ({ add, list }) => {
      const refused = await add()

      expect(refused.status).toBe(404)
      expect(refused.body).toMatchObject({
        message: 'No such Riot ID on that platform — check name, tag and platform',
      })
      expect(await list()).toEqual([])
    })
  })

  test('being throttled refuses the save before Riot is called', async () => {
    await withApp(
      fullFake(),
      async ({ add, list }) => {
        expect((await add()).status).toBe(200)

        const second = await add({ gameName: 'another name', tagLine: 'EUW' })
        expect(second.status).toBe(429)
        expect(second.body).toMatchObject({ retryAfterSeconds: 60 })
        // the first save's three calls only: the throttled one never reached Riot
        expect(second.calls).toHaveLength(3)

        expect((await list()).map((row) => row.gameName)).toEqual(['Canonical Name'])
      },
      { limit: 1 },
    )
  })

  test('euw1 is the default platform when the form does not send one', async () => {
    await withApp(fullFake(), async ({ add, list }) => {
      await add()

      expect((await list())[0]?.platform).toBe('euw1')
    })
  })

  test('the chosen platform is stored as chosen', async () => {
    await withApp(fullFake(), async ({ add, list }) => {
      await add({ ...typed, platform: 'na1' })

      expect((await list())[0]?.platform).toBe('na1')
    })
  })

  test('an unknown platform is a 422 and never reaches Riot', async () => {
    await withApp(fullFake(), async ({ add }) => {
      const out = await add({ ...typed, platform: 'europe' })

      expect(out.status).toBe(422)
      expect(out.calls).toHaveLength(0)
    })
  })
})
