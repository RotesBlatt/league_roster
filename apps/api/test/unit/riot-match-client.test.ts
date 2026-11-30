import { describe, expect, test } from 'bun:test'
import type { Platform } from '@lol/shared'
import { createFakeRiotClient, createRiotClient, type FetchLike } from '../../src/riot/client.ts'

/**
 * `getMatchIds` is the *list* half of the match-v5 read path (match-history.md §4.3, §12 step 3):
 * one call per account per cycle, the detail call is what costs. No network here — the injected
 * `fetch` answers, records the URL, and can 404, 429 or return nonsense, which the loop must
 * handle as a value rather than an exception.
 */

type Recorded = { url: string; headers: Record<string, string>; signal: AbortSignal }

const IDS = ['EUW1_7123456789', 'EUW1_7123456788']

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

function stubFetch(answer: () => Response = () => json(IDS)): {
  fetch: FetchLike
  calls: Recorded[]
} {
  const calls: Recorded[] = []

  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers, signal: init.signal })
      return answer()
    },
  }
}

const client = (fetch: FetchLike, apiKey = 'test-key') =>
  createRiotClient({ apiKey, fetch, timeoutMs: 1_000 })

const input = { puuid: 'PUUID-1', platform: 'euw1' as Platform }

const url = (call: Recorded) => new URL(call.url)

describe('createRiotClient.getMatchIds — the list call', () => {
  test('the regional host, the documented path, and the ids as our shape', async () => {
    const { fetch, calls } = stubFetch()
    const result = await client(fetch).getMatchIds(input)

    expect(result).toEqual({ ok: true, matchIds: IDS })
    expect(calls).toHaveLength(1)
    expect(url(calls[0]!).host).toBe('europe.api.riotgames.com')
    expect(url(calls[0]!).pathname).toBe('/lol/match/v5/matches/by-puuid/PUUID-1/ids')
    // nothing asked for → nothing sent, so Riot's own default (20) applies
    expect(url(calls[0]!).search).toBe('')
  })

  test('the key travels as X-Riot-Token, and a timeout signal is always set', async () => {
    const { fetch, calls } = stubFetch()
    await client(fetch, 'secret-key').getMatchIds(input)

    expect(calls[0]!.headers['X-Riot-Token']).toBe('secret-key')
    expect(calls[0]!.signal).toBeInstanceOf(AbortSignal)
  })

  test('the cursor is an instant: `startTime` is sent as epoch seconds', async () => {
    const { fetch, calls } = stubFetch()
    await client(fetch).getMatchIds({
      ...input,
      count: 100,
      start: 200,
      startTime: new Date('2026-11-27T12:00:00Z'),
    })

    const query = url(calls[0]!).searchParams
    expect(query.get('count')).toBe('100')
    expect(query.get('start')).toBe('200')
    expect(query.get('startTime')).toBe('1795780800')
  })

  test('never sends a queue filter — the queue id is classified locally (§4.3)', async () => {
    const { fetch, calls } = stubFetch()
    await client(fetch).getMatchIds({ ...input, count: 100 })

    expect(url(calls[0]!).searchParams.has('queue')).toBe(false)
    expect(url(calls[0]!).searchParams.has('type')).toBe(false)
  })

  test('an empty page is a real answer, not an error', async () => {
    const { fetch } = stubFetch(() => json([]))
    expect(await client(fetch).getMatchIds(input)).toEqual({ ok: true, matchIds: [] })
  })
})

describe('createRiotClient.getMatchIds — failures are values', () => {
  test('404 is not_found — a puuid Riot has never seen', async () => {
    const { fetch } = stubFetch(() => json({ status: 404 }, 404))
    expect(await client(fetch).getMatchIds(input)).toEqual({
      ok: false,
      error: { kind: 'not_found' },
    })
  })

  test('429 honours Retry-After, so the cycle can stop instead of retrying blind', async () => {
    const { fetch } = stubFetch(() => json({ status: 429 }, 429, { 'retry-after': '7' }))
    expect(await client(fetch).getMatchIds(input)).toEqual({
      ok: false,
      error: { kind: 'rate_limited', retryAfterSeconds: 7 },
    })
  })

  test('a body that is not a list is unavailable, never a crash', async () => {
    const { fetch } = stubFetch(() => json({ ids: IDS }))
    expect(await client(fetch).getMatchIds(input)).toEqual({
      ok: false,
      error: { kind: 'unavailable' },
    })
  })

  test('no key means no call at all, not even a rejected one', async () => {
    const { fetch, calls } = stubFetch()
    expect(await client(fetch, '').getMatchIds(input)).toEqual({
      ok: false,
      error: { kind: 'forbidden' },
    })
    expect(calls).toHaveLength(0)
  })
})

describe('createFakeRiotClient — match ids', () => {
  test('answers the list call from a canned body, and counts it', async () => {
    const riot = createFakeRiotClient({ matchIds: { body: IDS } })
    expect(await riot.getMatchIds(input)).toEqual({ ok: true, matchIds: IDS })
    expect(riot.calls).toHaveLength(1)
  })

  test('unconfigured answers [], so "nothing new" is the default and not a 404', async () => {
    expect(await createFakeRiotClient().getMatchIds(input)).toEqual({ ok: true, matchIds: [] })
  })
})

/** A payload just real enough to walk the whole path: parse → map → our shape. */
const START_MS = 1795780800000 // 2026-11-27T12:00:00Z

const matchDto = () => ({
  metadata: { dataVersion: '2', matchId: 'EUW1_7123456789', participants: [] },
  info: {
    gameStartTimestamp: START_MS,
    gameEndTimestamp: START_MS + 1_800_000,
    gameDuration: 1800,
    gameId: 7123456789,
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
      // fields the narrowing deliberately drops, and the archive must keep (§5)
      champLevel: 16,
      item0: 6655,
      challenges: { abilityUses: 42 },
      perks: { styles: [{ style: 8000 }] },
    })),
  },
})

const detail = { matchId: 'EUW1_7123456789', platform: 'euw1' as Platform }

describe('createRiotClient.getMatch — the detail call', () => {
  test('the regional host, the documented path, and our shape out of a Riot payload', async () => {
    const { fetch, calls } = stubFetch(() => json(matchDto()))
    const result = await client(fetch).getMatch(detail)

    if (!result.ok) throw new Error(`expected a match, got ${result.error.kind}`)

    expect(calls).toHaveLength(1)
    expect(url(calls[0]!).host).toBe('europe.api.riotgames.com')
    expect(url(calls[0]!).pathname).toBe('/lol/match/v5/matches/EUW1_7123456789')
    expect(url(calls[0]!).search).toBe('')
    expect(calls[0]!.headers['X-Riot-Token']).toBe('test-key')

    // the parser and the mapper ran: a Riot payload never reaches a caller
    expect(result.match.riotMatchId).toBe('EUW1_7123456789')
    expect(result.match.gameStartAt.toISOString()).toBe('2026-11-27T12:00:00.000Z')
    expect(result.match.participants).toHaveLength(10)
    expect(result.match.participants[0]?.cs).toBe(104)
    expect(result.match.participants[9]?.side).toBe(200)
  })

  test('hands back the body verbatim, so what the narrowing drops is still archived', async () => {
    const dto = matchDto()
    const { fetch } = stubFetch(() => json(dto))
    const result = await client(fetch).getMatch(detail)

    if (!result.ok) throw new Error(`expected a match, got ${result.error.kind}`)

    // the whole body, unchanged — compared as JSON so the assertion needs no legal `MatchDto`:
    // this fixture is a *partial* payload, and "we did not touch it" is the claim being tested
    expect(JSON.stringify(result.raw)).toBe(JSON.stringify(dto))
    // and specifically: the fields `parseMatch` drops on purpose are in the archive
    expect(result.raw.info.participants[0]?.challenges).toEqual({ abilityUses: 42 })
    expect(result.raw.info.participants[0]?.champLevel).toBe(16)
    expect(result.raw.info.participants[0]?.item0).toBe(6655)
    expect(result.raw.info.participants[0]?.perks?.styles?.[0]?.style).toBe(8000)
  })

  test('404 is not_found — the one answer the loop records in `match_skip` and never retries', async () => {
    const { fetch } = stubFetch(() => json({ status: 404 }, 404))
    expect(await client(fetch).getMatch(detail)).toEqual({
      ok: false,
      error: { kind: 'not_found' },
    })
  })

  test('429 honours Retry-After, so the cycle stops instead of paying for the retry', async () => {
    const { fetch } = stubFetch(() => json({ status: 429 }, 429, { 'retry-after': '30' }))
    expect(await client(fetch).getMatch(detail)).toEqual({
      ok: false,
      error: { kind: 'rate_limited', retryAfterSeconds: 30 },
    })
  })

  test('a body that is JSON but not a storable match is unavailable, never a half-row', async () => {
    const { fetch } = stubFetch(() => json({ info: { queueId: 440, mapId: 11 } }))
    expect(await client(fetch).getMatch(detail)).toEqual({
      ok: false,
      error: { kind: 'unavailable' },
    })
  })

  test('no key means no call at all', async () => {
    const { fetch, calls } = stubFetch()
    expect(await client(fetch, '').getMatch(detail)).toEqual({
      ok: false,
      error: { kind: 'forbidden' },
    })
    expect(calls).toHaveLength(0)
  })
})

describe('createFakeRiotClient — one match', () => {
  test('answers the detail call from a canned payload, and counts it', async () => {
    const riot = createFakeRiotClient({ match: { body: matchDto() } })
    const result = await riot.getMatch(detail)

    expect(result.ok && result.match.riotMatchId).toBe('EUW1_7123456789')
    expect(riot.calls).toHaveLength(1)
  })

  test('unconfigured is 404 — an unknown match is genuinely not found', async () => {
    expect(await createFakeRiotClient().getMatch(detail)).toEqual({
      ok: false,
      error: { kind: 'not_found' },
    })
  })

  test('a function answer lets every match id carry its own payload', async () => {
    // the sync test needs *different* games out of one fake; a single canned body would collapse
    // them onto one `riotMatchId` and the conflict clause would hide the bug
    const riot = createFakeRiotClient({
      match: (matchId) => ({
        body: { ...matchDto(), metadata: { ...matchDto().metadata, matchId } },
      }),
    })

    const first = await riot.getMatch({ ...detail, matchId: 'EUW1_1' })
    const second = await riot.getMatch({ ...detail, matchId: 'EUW1_2' })

    expect(first.ok && first.match.riotMatchId).toBe('EUW1_1')
    expect(second.ok && second.match.riotMatchId).toBe('EUW1_2')
  })

  test('a function answer can refuse one id and serve the next', async () => {
    const riot = createFakeRiotClient({
      match: (matchId) => (matchId === 'EUW1_404' ? { status: 404 } : { body: matchDto() }),
    })

    expect(await riot.getMatch({ ...detail, matchId: 'EUW1_404' })).toEqual({
      ok: false,
      error: { kind: 'not_found' },
    })
    expect((await riot.getMatch(detail)).ok).toBe(true)
  })
})
