import {
  type Division,
  isDivision,
  isTier,
  MATCH_SIDES,
  type MatchSide,
  rankQueueForQueueType,
  type Tier,
} from '@lol/shared'
import type { WireLeagueEntry, WireMatch, WireParticipant } from './wire.ts'

/**
 * Status → value, not exception (riot-api.md §6). Each kind is a different sentence to a different
 * person: `not_found` is the player's typo, `forbidden` is our dead API key. Merging them sends
 * people editing the wrong thing.
 */
export type RiotError =
  | { kind: 'not_found' }
  | { kind: 'bad_request' }
  | { kind: 'rate_limited'; retryAfterSeconds: number | null }
  | { kind: 'forbidden' }
  | { kind: 'unavailable' }
  | { kind: 'timeout' }

/** A tier, a division and LP, without the queue: which queue it is, the field name already says. */
export type Rank = {
  tier: Tier
  /** null above Diamond: Master, Grandmaster and Challenger have no divisions. */
  division: Division | null
  /** `leaguePoints` as Riot sends it: 0–99 below Master, continuous above. */
  lp: number
}

/** The tiers that carry no division — LP is their only progress signal. */
const DIVISIONLESS_TIERS: readonly Tier[] = ['MASTER', 'GRANDMASTER', 'CHALLENGER']

/** All three ranked queues, independently optional — playing one and not the other is normal. */
export type Ranks = {
  solo: Rank | null
  flex: Rank | null
  ranked5: Rank | null
}

/** `Retry-After` is seconds on Riot's 429; anything unparseable means "we do not know". */
function retryAfterSeconds(header: string | null | undefined): number | null {
  if (header === null || header === undefined) return null

  const seconds = Number(header)
  return Number.isInteger(seconds) && seconds >= 0 ? seconds : null
}

/**
 * Riot's status codes, as the five things they actually mean. 401 is folded into 403 on purpose:
 * both mean our key, not the player, and the UI sentence is the same.
 */
export function toRiotError(status: number, retryAfter?: string | null): RiotError {
  if (status === 404) return { kind: 'not_found' }
  if (status === 400) return { kind: 'bad_request' }
  if (status === 401 || status === 403) return { kind: 'forbidden' }
  if (status === 429)
    return { kind: 'rate_limited', retryAfterSeconds: retryAfterSeconds(retryAfter) }
  return { kind: 'unavailable' }
}

/**
 * Riot's payload → the shape we store (match-history.md §5). The parser already chose what is
 * acceptable; this decides what it *means*, and it is the only place that knows:
 *
 * - `gameDuration`'s unit (seconds post-11.20, milliseconds before — the presence of
 *   `gameEndTimestamp` is the discriminator, per the pinned spec);
 * - that `cs` is a column and `totalMinionsKilled + neutralMinionsKilled` is arithmetic;
 * - that `''` is not a lane, and a `side` outside 100/200 is not storable at all.
 */

export type RiotParticipant = {
  puuid: string
  side: MatchSide
  /** Riot's `participantId`, 1–10: the only stable ordering within one match. */
  slot: number
  championId: number
  /** Riot's string (`TOP`/`JUNGLE`/…), or `null` where the game has no lanes (§7). */
  teamPosition: string | null
  win: boolean
  kills: number
  deaths: number
  assists: number
  /** Our one number: lane minions plus jungle monsters, which is what a player reads as "CS". */
  cs: number
  goldEarned: number
  visionScore: number
}

export type RiotMatch = {
  /** Riot's `EUW1_7123456789` — the idempotency key of the whole sync (§4.4). */
  riotMatchId: string
  platformId: string | null
  gameStartAt: Date
  gameEndAt: Date | null
  /** Always seconds, whichever unit Riot sent — `isRemake` compares against a seconds threshold. */
  durationSeconds: number
  queueId: number
  /** Riot's map id — 11 is Summoner's Rift. The gate that decides whether this is stored at all (§6). */
  mapId: number
  gameType: string | null
  gameVersion: string | null
  participants: RiotParticipant[]
}

/**
 * The same field means two things depending on the patch it came from: before 11.20 it was the
 * milliseconds between start and end, after it is the longest `timePlayed` in seconds. `match-v4`
 * behaved like the first, so the change is real and not a docs artefact. `gameEndTimestamp` is the
 * field that tells them apart — it did not exist before 11.20.
 */
function durationSeconds(match: WireMatch): number {
  return match.gameEndTimestamp === null
    ? Math.round(match.gameDuration / 1000)
    : match.gameDuration
}

export function toRiotMatch(match: WireMatch): RiotMatch | null {
  const participants = match.participants.flatMap((entry): RiotParticipant[] => {
    // the CHECK in the schema only knows 100 and 200; a third side is a row we cannot store, and
    // half a game is worse than a retry, so the whole match is refused
    if (!(MATCH_SIDES as readonly number[]).includes(entry.teamId)) return []

    return [toRiotParticipant(entry, entry.teamId as MatchSide)]
  })
  if (participants.length !== match.participants.length) return null

  return {
    riotMatchId: match.matchId,
    platformId: match.platformId,
    gameStartAt: new Date(match.gameStartTimestamp),
    gameEndAt: match.gameEndTimestamp === null ? null : new Date(match.gameEndTimestamp),
    durationSeconds: durationSeconds(match),
    queueId: match.queueId,
    mapId: match.mapId,
    gameType: match.gameType,
    gameVersion: match.gameVersion,
    participants,
  }
}

function toRiotParticipant(entry: WireParticipant, side: MatchSide): RiotParticipant {
  return {
    puuid: entry.puuid,
    side,
    slot: entry.participantId,
    championId: entry.championId,
    // `''` is Riot's way of saying "this game has no lanes"; storing it would make an empty string
    // look like a position somebody could be matched against
    teamPosition: entry.teamPosition === '' ? null : entry.teamPosition,
    win: entry.win,
    kills: entry.kills,
    deaths: entry.deaths,
    assists: entry.assists,
    cs: entry.totalMinionsKilled + entry.neutralMinionsKilled,
    goldEarned: entry.goldEarned,
    visionScore: entry.visionScore,
  }
}
/**
 * One entry → one rank. Master and above keep their tier and drop the division, because the game
 * has none there — verified live on EUW1 (2026-11-21): all 300 challenger, 700 grandmaster and
 * 10 000 master entries carried `rank: "I"`, and `entries/by-puuid` answered the same. Riot does
 * not send a null we could key on, so this is a decision here, not a field to trust.
 * Below Diamond a division is required; an unreadable one drops the rank rather than half-store it.
 */
function toRank(entry: WireLeagueEntry): Rank | null {
  if (!isTier(entry.tier)) return null
  if (DIVISIONLESS_TIERS.includes(entry.tier)) {
    return { tier: entry.tier, division: null, lp: entry.leaguePoints }
  }

  return isDivision(entry.rank)
    ? { tier: entry.tier, division: entry.rank, lp: entry.leaguePoints }
    : null
}

/**
 * The league payload → the three ranks we store. Only our own queues and vocabulary survive:
 * a tier Riot invented last week is dropped, not written to a column whose CHECK would reject it.
 * The first entry for a queue wins, so the result is a snapshot rather than a merge.
 */
export function toRanks(entries: readonly WireLeagueEntry[]): Ranks {
  const ranks: Ranks = { solo: null, flex: null, ranked5: null }

  for (const entry of entries) {
    const slot = rankQueueForQueueType(entry.queueType)
    if (slot === null) continue
    if (ranks[slot]) continue

    ranks[slot] = toRank(entry)
  }

  return ranks
}
