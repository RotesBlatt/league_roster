import type { components, paths } from './generated/riot-api'

/**
 * The trust boundary (riot-api.md §2.1, §9). Riot's payloads are parsed here and nowhere else:
 * the generated DTOs say what Riot *says* it sends, these parsers decide what we actually accept.
 *
 * The wire types are `Required<Pick<generatedDto, …>>`: if Riot renames or removes a field we
 * store, this file stops compiling. Runtime validation stays narrow — a field we never read may
 * vanish without breaking anything.
 */

/**
 * Riot's own `match-v5` body, **unvalidated** — the type of the archive, not of a parse.
 *
 * `parseMatch` above decides what our *columns* may hold and deliberately ignores whatever it does
 * not know; this alias names the whole body so `match_raw.payload` can be read with the generated
 * DTO's shape. It is a reading convenience and never a runtime gate: validating the whole DTO on the
 * way in would turn "Riot added a field" into "we refused the game" (riot-api.md §2.1).
 */
export type RiotMatchPayload = components['schemas']['match-v5.MatchDto']

type AccountDto = components['schemas']['account-v1.AccountDto']
type SummonerDto = components['schemas']['summoner-v4.SummonerDTO']
type LeagueEntryDto = components['schemas']['league-v4.LeagueEntryDTO']
type ParticipantDto = components['schemas']['match-v5.ParticipantDto']

export type WireAccount = Required<Pick<AccountDto, 'puuid' | 'gameName' | 'tagLine'>>
export type WireSummoner = Required<Pick<SummonerDto, 'summonerLevel' | 'profileIconId'>>
export type WireLeagueEntry = Required<
  Pick<LeagueEntryDto, 'queueType' | 'tier' | 'rank' | 'leaguePoints'>
>

/**
 * The only paths this client calls, named against the generated spec so a rename is a compile
 * error rather than a 404 that looks like "no such player". Routes never build a URL (§1).
 *
 * Two host families: account and match-v5 live on the **regional** host, summoner and league on the
 * **platform** host. `client.ts` derives the region from the stored platform (riot-api.md §2).
 */
export const RiotPaths = {
  accountByRiotId: '/riot/account/v1/accounts/by-riot-id/{gameName}/{tagLine}',
  accountByPuuid: '/riot/account/v1/accounts/by-puuid/{puuid}',
  summonerByPuuid: '/lol/summoner/v4/summoners/by-puuid/{encryptedPUUID}',
  leagueEntriesByPuuid: '/lol/league/v4/entries/by-puuid/{encryptedPUUID}',
  matchIdsByPuuid: '/lol/match/v5/matches/by-puuid/{puuid}/ids',
  matchById: '/lol/match/v5/matches/{matchId}',
  // tournament-v5 is the **platform** family (`euw1`), like summoner-v4 — not the regional one
  tournamentGamesByCode: '/lol/tournament/v5/games/by-code/{tournamentCode}',
  tournamentCode: '/lol/tournament/v5/codes/{tournamentCode}',
} as const satisfies Record<string, keyof paths>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Non-empty string: Riot omits `gameName`/`tagLine` for accounts that have none. */
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** Whole numbers only — `summonerLevel` arrives as an integer and a float would be a surprise. */
const isWholeNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value)

/** `puuid`, plus the *canonical* label — which is how a re-resolve picks up a rename (§2). */
export function parseAccount(body: unknown): WireAccount | null {
  if (!isRecord(body)) return null

  const { puuid, gameName, tagLine } = body
  if (!isText(puuid) || !isText(gameName) || !isText(tagLine)) return null

  return { puuid, gameName, tagLine }
}

/** Level and icon; the deprecated `id`/`revisionDate` are deliberately not copied. */
export function parseSummoner(body: unknown): WireSummoner | null {
  if (!isRecord(body)) return null

  const { summonerLevel, profileIconId } = body
  if (!isWholeNumber(summonerLevel) || !isWholeNumber(profileIconId)) return null

  return { summonerLevel, profileIconId }
}

/**
 * One page of match ids, newest first — `[]` is a real answer (nothing new since the cursor).
 * Unreadable entries are dropped rather than poisoning the page, the same rule as `parseLeague`:
 * one malformed id must not cost us the other 99.
 */
export function parseMatchIds(body: unknown): string[] | null {
  if (!Array.isArray(body)) return null

  return body.filter(isText)
}

/**
 * One participant, narrowed to the columns we store (match-history.md §5, §5.1). Everything else a
 * real payload carries — perks, challenges, pings, `champLevel` — is deliberately not copied: a
 * column nobody reads is a column that can drift.
 */
export type WireParticipant = Required<
  Pick<
    ParticipantDto,
    | 'puuid'
    | 'teamId'
    | 'participantId'
    | 'championId'
    | 'teamPosition'
    | 'win'
    | 'kills'
    | 'deaths'
    | 'assists'
    | 'totalMinionsKilled'
    | 'neutralMinionsKilled'
    | 'goldEarned'
    | 'visionScore'
  >
>

/**
 * One match, verbatim and narrow. `gameStartTimestamp`/`gameEndTimestamp` stay Riot's epoch
 * **milliseconds** here; turning them into instants is the mapper's job, not the parser's.
 *
 * The nullable three are labels, not facts we need: a missing `gameVersion` costs a "gespielt auf
 * …" line, not the game. Everything in `WireParticipant` is stored, so it is required.
 */
export type WireMatch = {
  matchId: string
  platformId: string | null
  gameStartTimestamp: number
  /** Absent on payloads older than patch 11.20 — which is also how `gameDuration`'s unit is read. */
  gameEndTimestamp: number | null
  gameDuration: number
  queueId: number
  /** Riot's map: 11 is Summoner's Rift, 12 Howling Abyss, 30 Arena. Decides what we store (§6). */
  mapId: number
  gameType: string | null
  gameVersion: string | null
  participants: WireParticipant[]
}

const textOrNull = (value: unknown): string | null => (isText(value) ? value : null)

/** All thirteen stored fields, or `null` — a participant with a hole in it is not a participant. */
function parseParticipant(body: unknown): WireParticipant | null {
  if (!isRecord(body)) return null

  const {
    puuid,
    teamId,
    participantId,
    championId,
    teamPosition,
    win,
    kills,
    deaths,
    assists,
    totalMinionsKilled,
    neutralMinionsKilled,
    goldEarned,
    visionScore,
  } = body

  if (!isText(puuid)) return null
  // `''` is a real value — "no lane" on ARAM — and nulling it is the mapper's decision (§7)
  if (typeof teamPosition !== 'string') return null
  if (typeof win !== 'boolean') return null

  const numbers = [
    teamId,
    participantId,
    championId,
    kills,
    deaths,
    assists,
    totalMinionsKilled,
    neutralMinionsKilled,
    goldEarned,
    visionScore,
  ]
  if (!numbers.every(isWholeNumber)) return null

  return {
    puuid,
    teamId: teamId as number,
    participantId: participantId as number,
    championId: championId as number,
    teamPosition,
    win,
    kills: kills as number,
    deaths: deaths as number,
    assists: assists as number,
    totalMinionsKilled: totalMinionsKilled as number,
    neutralMinionsKilled: neutralMinionsKilled as number,
    goldEarned: goldEarned as number,
    visionScore: visionScore as number,
  }
}

/**
 * `GET /lol/match/v5/matches/{matchId}` → the parts we store, or `null`.
 *
 * `null` is reserved for "we cannot store this": one unreadable participant rejects the whole
 * match, because nine stored participants and a hole is a game that silently lies about who was in
 * it. Unknown *extra* fields pass freely — Riot adds them every few patches.
 */
export function parseMatch(body: unknown): WireMatch | null {
  if (!isRecord(body)) return null

  const { metadata, info } = body
  if (!isRecord(metadata) || !isRecord(info)) return null

  const { matchId } = metadata
  if (!isText(matchId)) return null

  const { gameStartTimestamp, gameDuration, queueId, mapId, participants } = info
  if (!isWholeNumber(gameStartTimestamp) || !isWholeNumber(gameDuration)) return null
  if (!isWholeNumber(queueId)) return null
  // required, not defaulted: without the map we cannot answer "is this a game we keep" (§6), and a
  // guessed 11 would store an Arena game — or a guessed 12 would silently drop a Rift one
  if (!isWholeNumber(mapId)) return null
  if (!Array.isArray(participants) || participants.length === 0) return null

  const parsed = participants.flatMap((entry): WireParticipant[] => {
    const value = parseParticipant(entry)
    return value === null ? [] : [value]
  })
  // a dropped participant is an incomplete game, which is the one thing this store must not hold
  if (parsed.length !== participants.length) return null

  return {
    matchId,
    platformId: textOrNull(info.platformId),
    gameStartTimestamp,
    gameEndTimestamp: isWholeNumber(info.gameEndTimestamp) ? info.gameEndTimestamp : null,
    gameDuration,
    queueId,
    mapId,
    gameType: textOrNull(info.gameType),
    gameVersion: textOrNull(info.gameVersion),
    participants: parsed,
  }
}

/**
 * The numeric game ids played on one tournament code (match-history.md §4.7).
 *
 * This is the join: Riot's `matchId` is `{PLATFORM}_{gameId}`, so each of these becomes a match row
 * directly — no timestamp guessing, no roster similarity. `[]` is "no games yet", which is why the
 * parser only refuses a body that is not a list of whole numbers.
 */
export function parseGameIds(body: unknown): number[] | null {
  if (!Array.isArray(body)) return null
  if (!body.every(isWholeNumber)) return null

  return body
}

/** What we keep from a code's configuration; the pick/spectator rules are Riot's business. */
export type WireTournamentCode = { code: string; teamSize: number }

/** A code Riot knows: enough to prove it exists and to record what kind of lobby it makes. */
export function parseTournamentCode(body: unknown): WireTournamentCode | null {
  if (!isRecord(body)) return null

  const { tournamentCode, teamSize } = body
  if (!isText(tournamentCode) || !isWholeNumber(teamSize)) return null

  return { code: tournamentCode, teamSize }
}

/**
 * One entry per ranked queue. `[]` is a valid answer — an unranked player — so `null` is reserved
 * for "this body is not a league list at all". Individual unreadable entries are dropped rather
 * than poisoning the list: a TFT entry with no `rank` must not cost us the solo one.
 */
export function parseLeague(body: unknown): WireLeagueEntry[] | null {
  if (!Array.isArray(body)) return null

  return body.flatMap((entry): WireLeagueEntry[] => {
    if (!isRecord(entry)) return []

    const { queueType, tier, rank, leaguePoints } = entry
    if (
      !isText(queueType) ||
      !isText(tier) ||
      !isText(rank) ||
      !isWholeNumber(leaguePoints)
    ) {
      return []
    }

    // `rank` is always present — for Master and above it is a meaningless "I" that toRanks drops
    return [{ queueType, tier, rank, leaguePoints }]
  })
}
