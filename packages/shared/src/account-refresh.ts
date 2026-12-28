import { rankQueueForQueueId } from './riot.ts'

/**
 * When a Riot account snapshot needs refreshing (account-refresh.md §2, §4).
 *
 * These are plain rules over values so the hourly match-sync tick only wires them to the Riot
 * client and the database; nothing here knows about either.
 */

/** The daily fallback: a snapshot older than this is refreshed even without a new ranked game. */
export const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000

/** `null` means no successful snapshot yet, so the first daily fallback refreshes it. */
export function isRefreshDue(
  fetchedAt: Date | null,
  now: Date,
  intervalMs: number = REFRESH_INTERVAL_MS,
): boolean {
  if (fetchedAt === null) return true
  return now.getTime() - fetchedAt.getTime() > intervalMs
}

/** A newly stored game triggers an immediate refresh only when its queue can change a rank. */
export function didCreatedGameTriggerRefresh(queueIds: readonly number[]): boolean {
  return queueIds.some((queueId) => rankQueueForQueueId(queueId) !== null)
}
