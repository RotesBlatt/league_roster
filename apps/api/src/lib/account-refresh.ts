import type {
  AccountByPuuidResult,
  RanksResult,
  SummonerResult,
} from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import type { RiotAccountSnapshot } from './riot-accounts.ts'

/**
 * The all-or-nothing snapshot decision (account-refresh.md §3, §4).
 *
 * Pure: the tick fetches the calls, this decides whether they become one write. Any failed call
 * leaves the previous snapshot untouched; an empty league answer is a successful "unranked".
 */
export type RefreshSnapshot = Omit<RiotAccountSnapshot, 'puuid' | 'verifiedAt'>

export type RefreshLabel = { gameName: string; tagLine: string }

export type RefreshDecision =
  | { ok: true; snapshot: RefreshSnapshot; label: RefreshLabel | null }
  | { ok: false; error: RiotError }

export function decideRefresh({
  summoner,
  ranks,
  account,
  now,
}: {
  summoner: SummonerResult
  ranks: RanksResult
  /** Only passed on the daily fallback, where the current label is also checked. */
  account?: AccountByPuuidResult
  now: Date
}): RefreshDecision {
  if (!summoner.ok) return { ok: false, error: summoner.error }
  if (!ranks.ok) return { ok: false, error: ranks.error }

  let label: RefreshLabel | null = null
  if (account !== undefined) {
    if (!account.ok) return { ok: false, error: account.error }
    label = { gameName: account.account.gameName, tagLine: account.account.tagLine }
  }

  const { solo, flex, ranked5 } = ranks.ranks

  return {
    ok: true,
    label,
    snapshot: {
      summonerLevel: summoner.summoner.summonerLevel,
      profileIconId: summoner.summoner.profileIconId,
      soloTier: solo?.tier ?? null,
      soloDivision: solo?.division ?? null,
      soloLP: solo?.lp ?? null,
      flexTier: flex?.tier ?? null,
      flexDivision: flex?.division ?? null,
      flexLP: flex?.lp ?? null,
      ranked5Tier: ranked5?.tier ?? null,
      ranked5Division: ranked5?.division ?? null,
      ranked5LP: ranked5?.lp ?? null,
      fetchedAt: now,
    },
  }
}
