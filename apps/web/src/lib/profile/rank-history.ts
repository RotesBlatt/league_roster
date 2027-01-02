import type { Division, Queue, Tier } from '@lol/shared'
import { getLocale, type Locale } from '@paraglide/runtime.js'
import { formatDate } from '../i18n/format.ts'
import { rankLabel, rankLpText } from './rank.ts'

/**
 * What an expanded rank-history row says (rank-history.md §5). Pure, so the chart hover detail,
 * the legend and the change list all use the same wording and date format.
 */

export const RANK_QUEUE_LABELS: Record<Queue, string> = {
  solo: 'Solo',
  flex: 'Flex',
  ranked5: 'Ranked 5v5',
}

export function rankHistoryDateLabel(recordedAt: number, locale: Locale = getLocale()): string {
  return formatDate(recordedAt, locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Short axis tick date, without the year the tooltip already carries. */
export function rankHistoryShortDateLabel(
  recordedAt: number,
  locale: Locale = getLocale(),
): string {
  return formatDate(recordedAt, locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

/** "Platinum IV · 20 LP" — LP for every tier here, unlike the profile account row. */
export function rankHistoryRankLabel(rank: {
  tier: Tier | null
  division: Division | null
  lp: number | null
}): string {
  if (rank.tier === null) return 'Unranked'

  const value = { tier: rank.tier, division: rank.division, lp: rank.lp }
  const label = rankLabel(value)
  const lp = rankLpText(value)
  return lp === null ? label : `${label} · ${lp}`
}

/** "Solo · Platinum IV · 20 LP · 2 Dec 2026" — the exact point detail on hover. */
export function rankHistoryEntryLabel(
  queue: Queue,
  entry: {
    tier: Tier | null
    division: Division | null
    lp: number | null
    recordedAt: number
  },
  locale: Locale = getLocale(),
): string {
  return `${RANK_QUEUE_LABELS[queue]} · ${rankHistoryRankLabel(entry)} · ${rankHistoryDateLabel(entry.recordedAt, locale)}`
}
