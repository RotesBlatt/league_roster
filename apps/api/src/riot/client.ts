import { type Platform, platformRegion } from '@lol/shared'
import {
  type Ranks,
  type RiotError,
  type RiotMatch,
  toRanks,
  toRiotError,
  toRiotMatch,
} from './mappers.ts'
import {
  parseAccount,
  parseGameIds,
  parseLeague,
  parseMatch,
  parseMatchIds,
  parseSummoner,
  parseTournamentCode,
  type RiotMatchPayload,
  RiotPaths,
  type WireTournamentCode,
} from './wire.ts'

/**
 * The only module that speaks Riot (riot-api.md §1). Everything Riot-shaped lives here: two host
 * families, the header, the timeout, the three-call composition. Routes get `lookupAccount()` and
 * our shapes — never a URL, never a Riot payload.
 *
 * `fetch` is injected for the same reason `db` and `auth` are: a test must be able to answer 404,
 * 429, 403 and "the socket hung" without a network call.
 */

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Response>

export type LookupInput = {
  gameName: string
  tagLine: string
  platform: Platform
}

/** A refresh addresses the stored identity: the puuid and the platform that serves it. */
export type PuuidInput = { puuid: string; platform: Platform }

export type SummonerFacts = { summonerLevel: number; profileIconId: number }
export type AccountIdentity = { puuid: string; gameName: string; tagLine: string }

export type SummonerResult =
  | { ok: true; summoner: SummonerFacts }
  | { ok: false; error: RiotError }

export type RanksResult =
  | { ok: true; ranks: Ranks }
  | { ok: false; error: RiotError }

export type AccountByPuuidResult =
  | { ok: true; account: AccountIdentity }
  | { ok: false; error: RiotError }

/** What we store from one check: identity, the summoner facts, and both ranked queues. */
export type AccountSnapshot = {
  puuid: string
  /** Riot's *canonical* label, not what the player typed — that is how a rename lands here (§2). */
  gameName: string
  tagLine: string
  summonerLevel: number | null
  profileIconId: number | null
  ranks: Ranks
}

export type LookupResult =
  | { ok: true; account: AccountSnapshot; partial: boolean }
  | { ok: false; error: RiotError }

/** The *list* half of match-v5: which games exist for this account (§4.3). A detail call costs. */
export type MatchIdsInput = {
  puuid: string
  /** Only the stored platform: the regional host (which serves match-v5) is derived from it. */
  platform: Platform
  /** Page size, Riot's 0–100. Omitted means Riot's default (20). */
  count?: number
  /** 0-based offset, for walking a page boundary without moving the time cursor. */
  start?: number
  /** Cheap pre-filter; sent as epoch **seconds**, which is what Riot takes. */
  startTime?: Date
}

export type MatchIdsResult = { ok: true; matchIds: string[] } | { ok: false; error: RiotError }

/** The *detail* half of match-v5: one game, every participant, as our shape (§4.4, §5.1). */
export type MatchInput = { matchId: string; platform: Platform }

/**
 * Two things come back and they are not the same thing: `match` is what the derived rows store, and
 * `raw` is the body Riot actually sent — unvalidated beyond the narrow parse that produced `match`,
 * and kept so `match_raw` can archive what the columns drop (§5). Carrying both here, rather than
 * inside `RiotMatch`, keeps "our shape" honest: nothing downstream has to know a DTO is in flight.
 *
 * A failure carries neither: there is no archive of a game we could not parse.
 */
export type MatchResult =
  | { ok: true; match: RiotMatch; raw: RiotMatchPayload }
  | { ok: false; error: RiotError }

/** One tournament code, on the **platform** family — the same host shape as summoner-v4. */
export type TournamentCodeInput = { platform: Platform; tournamentCode: string }

export type TournamentGameIdsResult =
  | { ok: true; gameIds: number[] }
  | { ok: false; error: RiotError }

export type TournamentCodeResult =
  | { ok: true; code: WireTournamentCode }
  | { ok: false; error: RiotError }

export type RiotClient = {
  lookupAccount(input: LookupInput): Promise<LookupResult>
  /** The refresh's three by-puuid calls (account-refresh.md §3): summoner and ranks, plus the label. */
  getSummonerByPuuid(input: PuuidInput): Promise<SummonerResult>
  getRanksByPuuid(input: PuuidInput): Promise<RanksResult>
  getAccountByPuuid(input: PuuidInput): Promise<AccountByPuuidResult>
  getMatchIds(input: MatchIdsInput): Promise<MatchIdsResult>
  getMatch(input: MatchInput): Promise<MatchResult>
  /**
   * The **exact join** (§4.7): the numeric game ids played on a code. Riot's `matchId` is
   * `{PLATFORM}_{gameId}`, so each id here is a match row, not a guess.
   *
   * `forbidden` is the expected answer for a key that cannot query codes — the caller degrades to
   * "Turnierdaten fehlen" rather than failing the request.
   */
  getGamesByCode(input: TournamentCodeInput): Promise<TournamentGameIdsResult>
  /** A code Riot knows, so ingesting a league's code proves it exists before it becomes a row. */
  getCode(input: TournamentCodeInput): Promise<TournamentCodeResult>
}

export type RiotClientOptions = {
  apiKey: string
  /** `globalThis.fetch` in production; a stub in tests. */
  fetch?: FetchLike
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 5_000

const host = (name: string) => `https://${name}.api.riotgames.com`

/** The spec's own placeholders, filled and encoded in one place. */
function fillPath(template: string, params: Record<string, string>): string {
  return Object.entries(params).reduce(
    (path, [name, value]) => path.replace(`{${name}}`, encodeURIComponent(value)),
    template,
  )
}

/**
 * `startTime` is an instant in our code and epoch **seconds** on Riot's wire (§5.3, §4.3) — the
 * conversion belongs here, so no caller has to know which unit the query takes.
 */
const epochSeconds = (at: Date) => Math.floor(at.getTime() / 1000)

type Call<T> = { ok: true; value: T } | { ok: false; error: RiotError }

/**
 * One HTTP call → a value or a `RiotError`. Nothing here throws: a hung socket is `timeout`, a
 * broken body is `unavailable`, and a non-2xx goes through the status mapping in `mappers.ts`.
 */
function createRequest(
  options: Required<Pick<RiotClientOptions, 'apiKey' | 'fetch' | 'timeoutMs'>>,
) {
  return async function request<T>(
    hostName: string,
    path: string,
    parse: (body: unknown) => T | null,
  ): Promise<Call<T>> {
    let response: Response
    try {
      response = await options.fetch(`${host(hostName)}${path}`, {
        headers: { 'X-Riot-Token': options.apiKey },
        signal: AbortSignal.timeout(options.timeoutMs),
      })
    } catch {
      // timeout, DNS, reset: the player cannot act on the difference, so one kind covers them
      return { ok: false, error: { kind: 'timeout' } }
    }

    if (!response.ok) {
      return {
        ok: false,
        error: toRiotError(response.status, response.headers.get('retry-after')),
      }
    }

    let body: unknown
    try {
      body = await response.json()
    } catch {
      return { ok: false, error: { kind: 'unavailable' } }
    }

    const value = parse(body)
    // a body that parsed to JSON but not to our shape must not become a half-filled account
    return value === null ? { ok: false, error: { kind: 'unavailable' } } : { ok: true, value }
  }
}

export function createRiotClient({
  apiKey,
  fetch = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: RiotClientOptions): RiotClient {
  const request = createRequest({ apiKey, fetch, timeoutMs })

  return {
    /**
     * Account + summoner + rank, composed here rather than in the route (§3): one budget number,
     * one fake to configure, one place where "partial" is decided.
     *
     * Step 1 failing is a failed lookup (`not_found`, `forbidden`, …). Steps 2–3 failing is a
     * **partial** success: the account exists, we simply have less to show, and the row is stored
     * unverified without being an error (§5).
     */
    async lookupAccount({ gameName, tagLine, platform }) {
      // the rule the wiring relies on: no key, no call — not even a rejected one
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }

      const region = platformRegion(platform)
      // the platform is guarded at the boundary; a value outside our list must not become a host
      if (region === null) return { ok: false, error: { kind: 'bad_request' } }

      const account = await request(
        region,
        fillPath(RiotPaths.accountByRiotId, { gameName, tagLine }),
        parseAccount,
      )
      if (!account.ok) return account

      const byPuuid = { encryptedPUUID: account.value.puuid }
      const summoner = await request(
        platform,
        fillPath(RiotPaths.summonerByPuuid, byPuuid),
        parseSummoner,
      )
      const league = await request(
        platform,
        fillPath(RiotPaths.leagueEntriesByPuuid, byPuuid),
        parseLeague,
      )

      return {
        ok: true,
        partial: !summoner.ok || !league.ok,
        account: {
          ...account.value,
          summonerLevel: summoner.ok ? summoner.value.summonerLevel : null,
          profileIconId: summoner.ok ? summoner.value.profileIconId : null,
          ranks: league.ok ? toRanks(league.value) : { solo: null, flex: null, ranked5: null },
        },
      }
    },

    /** Summoner level and icon by puuid, on the platform host (account-refresh.md §3). */
    async getSummonerByPuuid({ puuid, platform }) {
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }
      if (platformRegion(platform) === null) return { ok: false, error: { kind: 'bad_request' } }

      const result = await request(
        platform,
        fillPath(RiotPaths.summonerByPuuid, { encryptedPUUID: puuid }),
        parseSummoner,
      )

      return result.ok ? { ok: true, summoner: result.value } : result
    },

    /** All three ranked queues with LP by puuid, on the platform host. */
    async getRanksByPuuid({ puuid, platform }) {
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }
      if (platformRegion(platform) === null) return { ok: false, error: { kind: 'bad_request' } }

      const result = await request(
        platform,
        fillPath(RiotPaths.leagueEntriesByPuuid, { encryptedPUUID: puuid }),
        parseLeague,
      )

      return result.ok ? { ok: true, ranks: toRanks(result.value) } : result
    },

    /** Riot's current label for a puuid, on the regional host — the daily rename check. */
    async getAccountByPuuid({ puuid, platform }) {
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }

      const region = platformRegion(platform)
      if (region === null) return { ok: false, error: { kind: 'bad_request' } }

      const result = await request(
        region,
        fillPath(RiotPaths.accountByPuuid, { puuid }),
        parseAccount,
      )

      return result.ok ? { ok: true, account: result.value } : result
    },

    /**
     * Which games exist for one account, newest first (§4.3). Deliberately sends no `queue` filter:
     * Riot is known to return nothing for a queue the game exists in, so classification happens
     * locally (`classifyQueue`) and this call asks for *everything* since the cursor.
     */
    async getMatchIds({ puuid, platform, count, start, startTime }) {
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }

      const region = platformRegion(platform)
      if (region === null) return { ok: false, error: { kind: 'bad_request' } }

      const query = new URLSearchParams()
      if (count !== undefined) query.set('count', String(count))
      if (start !== undefined) query.set('start', String(start))
      if (startTime !== undefined) query.set('startTime', String(epochSeconds(startTime)))

      const path = fillPath(RiotPaths.matchIdsByPuuid, { puuid })
      const search = query.toString()
      const result = await request(
        region,
        search.length === 0 ? path : `${path}?${search}`,
        parseMatchIds,
      )

      return result.ok ? { ok: true, matchIds: result.value } : result
    },

    /**
     * One game by its Riot id (§4.4). The payload is parsed and mapped here, so the caller stores
     * our shape and never sees a generated DTO — or half of one: a body we cannot parse is
     * `unavailable`, not a partially-filled match. The *body* is handed back beside it as `raw`,
     * because that is the only moment it exists: `match_raw` archives what the columns drop (§5), and
     * a re-fetch later is a detail call we no longer need to pay for.
     *
     * A 404 is `not_found` and means "Riot does not have this game" — the one answer that becomes a
     * `match_skip` row instead of a retry (§4.3).
     */
    async getMatch({ matchId, platform }) {
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }

      const region = platformRegion(platform)
      if (region === null) return { ok: false, error: { kind: 'bad_request' } }

      const result = await request(region, fillPath(RiotPaths.matchById, { matchId }), (body) => {
        const wire = parseMatch(body)
        if (wire === null) return null

        const match = toRiotMatch(wire)
        if (match === null) return null

        // the alias names Riot's documented body; the narrow parse above is what earned the claim,
        // and no field below is ever read through it without a check (`wire.ts`)
        return { match, raw: body as RiotMatchPayload }
      })

      return result.ok ? { ok: true, match: result.value.match, raw: result.value.raw } : result
    },

    /**
     * Which games were played on one tournament code (§4.7).
     *
     * Note the host: `platform`, not the region `by-puuid` uses. tournament-v5 is platform-routed,
     * and getting this wrong is a 404 that looks like "this code has no games".
     */
    async getGamesByCode({ platform, tournamentCode }) {
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }
      if (platformRegion(platform) === null) return { ok: false, error: { kind: 'bad_request' } }

      const result = await request(
        platform,
        fillPath(RiotPaths.tournamentGamesByCode, { tournamentCode }),
        parseGameIds,
      )

      return result.ok ? { ok: true, gameIds: result.value } : result
    },

    /** A code's configuration, narrowed to "it exists and makes this size of lobby". */
    async getCode({ platform, tournamentCode }) {
      if (apiKey.length === 0) return { ok: false, error: { kind: 'forbidden' } }
      if (platformRegion(platform) === null) return { ok: false, error: { kind: 'bad_request' } }

      const result = await request(
        platform,
        fillPath(RiotPaths.tournamentCode, { tournamentCode }),
        parseTournamentCode,
      )

      return result.ok ? { ok: true, code: result.value } : result
    },
  }
}

/** One canned answer per step; an unconfigured step answers 404, never a plausible invention. */
export type FakeAnswer = { body: unknown } | { status: number; retryAfter?: string }

/**
 * `'echo'` answers the Riot ID that was asked for, with a puuid derived from it. Route tests that
 * add several accounts need each one to be a distinct player, which a single canned body is not.
 */
type FakeAccountAnswer = FakeAnswer | 'echo'

/**
 * A detail answer, fixed or derived from the id. The sync tests need *different* games out of one
 * fake: a single canned body collapses every id onto one `riotMatchId`, and the writer's conflict
 * clause would then hide the very bug those tests exist to catch.
 */
type FakeMatchAnswer = FakeAnswer | ((matchId: string) => FakeAnswer)

export type FakeRiotOptions = {
  account?: FakeAccountAnswer
  /** The account-by-puuid lookup the daily snapshot refresh uses. */
  accountByPuuid?: FakeAnswer
  summoner?: FakeAnswer
  league?: FakeAnswer
  /** The match-v5 list call. Unconfigured answers `[]`: "nothing new" is the honest default. */
  matchIds?: FakeAnswer | ((url: string) => FakeAnswer)
  /** One match by id. Unconfigured is 404 — an unknown match genuinely is not found. */
  match?: FakeMatchAnswer
  /** Game ids for a code. Unconfigured is **403**: a key that cannot query codes is the real case. */
  tournamentGameIds?: FakeAnswer
  /** One tournament code. Unconfigured is 403 for the same reason. */
  tournamentCode?: FakeAnswer
}

export type FakeRiotClient = RiotClient & {
  /** The URLs that were asked for, in order — the budget is countable in tests. */
  calls: string[]
}

/**
 * The real client over a canned `fetch`, not a second implementation: the composition, parsers and
 * mapping are the ones production runs, so a route test cannot pass against a fake that drifted.
 */
export function createFakeRiotClient(options: FakeRiotOptions = {}): FakeRiotClient {
  const calls: string[] = []

  const answer = (canned: FakeAnswer | undefined, fallback: () => Response) => {
    if (canned === undefined) return fallback()
    if ('body' in canned) return new Response(JSON.stringify(canned.body), { status: 200 })

    const headers = canned.retryAfter ? { 'retry-after': canned.retryAfter } : undefined
    return new Response(JSON.stringify({ status: canned.status }), {
      status: canned.status,
      headers,
    })
  }

  const notFound = () => new Response(JSON.stringify({ status: 404 }), { status: 404 })

  /** The honest default for the tournament family: no provider, or a development key. */
  const forbidden = () => new Response(JSON.stringify({ status: 403 }), { status: 403 })

  /** `…/accounts/by-riot-id/{gameName}/{tagLine}` answered as the caller asked it. */
  const echo = (url: string) => {
    const [, , , , , , rawName, rawTag] = new URL(url).pathname.split('/')
    const gameName = decodeURIComponent(rawName ?? '')
    const tagLine = decodeURIComponent(rawTag ?? '')

    return new Response(
      JSON.stringify({ puuid: `puuid-${gameName}-${tagLine}`, gameName, tagLine }),
      { status: 200 },
    )
  }

  const fetch: FetchLike = async (url) => {
    calls.push(url)

    if (url.includes('/riot/account/v1/accounts/by-puuid/')) {
      return answer(options.accountByPuuid, notFound)
    }
    if (url.includes('/riot/account/v1/')) {
      return options.account === 'echo' ? echo(url) : answer(options.account, notFound)
    }
    if (url.includes('/lol/summoner/v4/')) return answer(options.summoner, notFound)
    if (url.includes('/lol/tournament/v5/games/by-code/')) {
      return answer(options.tournamentGameIds, forbidden)
    }
    if (url.includes('/lol/tournament/v5/codes/')) {
      return answer(options.tournamentCode, forbidden)
    }
    if (url.includes('/lol/match/v5/matches/by-puuid/')) {
      const canned =
        typeof options.matchIds === 'function' ? options.matchIds(url) : options.matchIds
      if (canned === undefined) return new Response('[]', { status: 200 })

      // A plain list is a real listing, so honour `start`/`count`: Riot paginates, and a fake that
      // answers the whole array for every page makes every paging test prove nothing.
      if ('body' in canned && Array.isArray(canned.body)) {
        const query = new URL(url).searchParams
        const start = Number(query.get('start') ?? 0)
        // 20 is Riot's own default page size
        const count = Number(query.get('count') ?? 20)

        return new Response(JSON.stringify(canned.body.slice(start, start + count)), {
          status: 200,
        })
      }

      return answer(canned, () => new Response('[]', { status: 200 }))
    }
    // after by-puuid: `/matches/{matchId}` also matches the prefix, and the timeline is not ours
    if (url.includes('/lol/match/v5/matches/') && !url.includes('/timeline')) {
      const path = new URL(url).pathname
      const matchId = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1))
      const canned = options.match
      const resolved = typeof canned === 'function' ? canned(matchId) : canned

      return answer(resolved, notFound)
    }

    return answer(options.league, () => new Response('[]', { status: 200 }))
  }

  return { ...createRiotClient({ apiKey: 'fake-key', fetch }), calls }
}
