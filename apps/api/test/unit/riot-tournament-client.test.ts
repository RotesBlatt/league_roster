import { describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { createFakeRiotClient, createRiotClient, type FetchLike } from '../../src/riot/client.ts'

/**
 * The tournament half of the client (match-history.md §4.7).
 *
 * Two calls and one sentence of design: **`games/by-code` is the join**. Riot's `matchId` is
 * `{PLATFORM}_{gameId}`, so the numeric ids this returns are match ids once prefixed — an exact
 * membership fact, not "same timestamp, similar roster".
 *
 * It is also the one endpoint **no key we hold can call**: the development-tier `tournament-stub-v5`
 * family does not expose it (verified against the pinned spec), so this is built and tested against
 * a fake exactly like the match-v5 read path was. What a 403 must therefore do is degrade, not throw
 * — that is the case that decides whether a missing production key breaks the games list.
 *
 * The host is the **platform** one (`euw1`), not the regional one: tournament-v5 is platform-routed,
 * unlike `by-puuid` lists.
 */

type Recorded = { url: string; headers: Record<string, string> }

const CODE = 'EUW1-2b1a-4c3d'
const input = { platform: 'euw1' as Platform, tournamentCode: CODE }

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

function stubFetch(answer: () => Response = () => json([7123456789])): {
  fetch: FetchLike
  calls: Recorded[]
} {
  const calls: Recorded[] = []

  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers })
      return answer()
    },
  }
}

const client = (fetch: FetchLike, apiKey = 'test-key') =>
  createRiotClient({ apiKey, fetch, timeoutMs: 1_000 })

const url = (call: Recorded) => new URL(call.url)

describe('createRiotClient.getGamesByCode — the exact join', () => {
  test('the platform host, the documented path, and Riot’s numeric game ids', async () => {
    const { fetch, calls } = stubFetch(() => json([7123456789, 7123456790]))

    expect(await client(fetch).getGamesByCode(input)).toEqual({
      ok: true,
      gameIds: [7123456789, 7123456790],
    })
    expect(calls).toHaveLength(1)
    expect(url(calls[0]!).host).toBe('euw1.api.riotgames.com')
    expect(url(calls[0]!).pathname).toBe(
      `/lol/tournament/v5/games/by-code/${encodeURIComponent(CODE)}`,
    )
    expect(calls[0]!.headers['X-Riot-Token']).toBe('test-key')
  })

  test('a code with no games yet is an empty list, not an error', async () => {
    const { fetch } = stubFetch(() => json([]))
    expect(await client(fetch).getGamesByCode(input)).toEqual({ ok: true, gameIds: [] })
  })

  test('a code we cannot query is forbidden — the answer the UI degrades on', async () => {
    // no provider registered, or a development key: "Turnierdaten fehlen", never a broken page
    const { fetch } = stubFetch(() => json({ status: 403 }, 403))
    expect(await client(fetch).getGamesByCode(input)).toEqual({
      ok: false,
      error: { kind: 'forbidden' },
    })
  })

  test('404 is not_found — the code does not exist, which is not the same as forbidden', async () => {
    const { fetch } = stubFetch(() => json({ status: 404 }, 404))
    expect(await client(fetch).getGamesByCode(input)).toEqual({
      ok: false,
      error: { kind: 'not_found' },
    })
  })

  test('a body that is not a list of whole numbers is unavailable, never a crash', async () => {
    const { fetch } = stubFetch(() => json({ gameIds: [1] }))
    expect(await client(fetch).getGamesByCode(input)).toEqual({
      ok: false,
      error: { kind: 'unavailable' },
    })
  })

  test('no key means no call at all', async () => {
    const { fetch, calls } = stubFetch()
    expect(await client(fetch, '').getGamesByCode(input)).toEqual({
      ok: false,
      error: { kind: 'forbidden' },
    })
    expect(calls).toHaveLength(0)
  })
})

describe('createRiotClient.getCode — what ingesting a league code needs', () => {
  test('the code’s own configuration, narrowed to what we store', async () => {
    const { fetch, calls } = stubFetch(() =>
      json({
        tournamentCode: CODE,
        teamSize: 5,
        pickType: 'ALL_RANDOM',
        mapType: 'SUMMONERS_RIFT',
      }),
    )

    expect(await client(fetch).getCode(input)).toEqual({
      ok: true,
      code: { code: CODE, teamSize: 5 },
    })
    expect(url(calls[0]!).pathname).toBe(`/lol/tournament/v5/codes/${encodeURIComponent(CODE)}`)
  })

  test('a code Riot does not know is not_found, so a typo does not become a tournament row', async () => {
    const { fetch } = stubFetch(() => json({ status: 404 }, 404))
    expect(await client(fetch).getCode(input)).toEqual({
      ok: false,
      error: { kind: 'not_found' },
    })
  })
})

describe('createFakeRiotClient — tournaments', () => {
  test('answers both calls from canned bodies', async () => {
    const riot = createFakeRiotClient({
      tournamentGameIds: { body: [7123456789] },
      tournamentCode: { body: { tournamentCode: CODE, teamSize: 5 } },
    })

    expect(await riot.getGamesByCode(input)).toEqual({ ok: true, gameIds: [7123456789] })
    expect((await riot.getCode(input)).ok).toBe(true)
    expect(riot.calls).toHaveLength(2)
  })

  test('unconfigured answers 403 — the honest default for a key that cannot query codes', async () => {
    expect(await createFakeRiotClient().getGamesByCode(input)).toEqual({
      ok: false,
      error: { kind: 'forbidden' },
    })
  })
})
