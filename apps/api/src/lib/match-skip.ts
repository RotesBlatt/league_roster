import { eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { matchSkips } from '../db/schema.ts'

/**
 * The skip list (match-history.md §4.3, §5) — the one table whose whole purpose is to *not* do work.
 *
 * Riot lists games it will not serve: transient gaps, and very old games get pruned. Without a
 * record, every hourly cycle asks for them again and calls it progress. The retry *is* the bug, so
 * the row is the fix — not a log line, which nobody reads on the third day.
 *
 * It is deliberately permanent: a game Riot has pruned will not come back, and one that was a
 * transient gap is cheaper to lose than to re-ask for forever. Revisiting that means deleting the
 * row by hand, which is the correct amount of friction.
 *
 * Both functions are a primary-key probe on the id itself, because the skip exists *before* (and
 * without) a `match` row: there is nothing else to key on.
 */

/** Has this id already been given up on? Asked before every detail fetch, so it must stay cheap. */
export async function wasSkipped(db: Db, matchId: string): Promise<boolean> {
  const rows = await db
    .select({ matchId: matchSkips.matchId })
    .from(matchSkips)
    .where(eq(matchSkips.matchId, matchId))
    .limit(1)

  return rows.length > 0
}

export type RecordSkippedInput = {
  ids: readonly string[]
  /** Why we stopped asking — Riot's error kind, so the row says something a reader can act on. */
  reason: string
  now?: Date
}

/**
 * Records the ids a walk found unservable.
 *
 * **Conflict-ignoring, not incrementing.** If the row is already there we did not fetch the game
 * again — that is the entire point — so there is no second attempt to count. `attempts` staying at
 * 1 is the honest value, and it keeps two walking accounts from turning it into a counter with no
 * meaning.
 */
export async function recordSkippedMatches(
  db: Db,
  { ids, reason, now = new Date() }: RecordSkippedInput,
): Promise<void> {
  if (ids.length === 0) return

  await db
    .insert(matchSkips)
    .values(ids.map((matchId) => ({ matchId, reason, attempts: 1, lastAttemptAt: now })))
    .onConflictDoNothing({ target: matchSkips.matchId })
}
