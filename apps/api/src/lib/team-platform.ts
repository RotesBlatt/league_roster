import { DEFAULT_RIOT_PLATFORM, isPlatform, type Platform } from '@lol/shared'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { memberships, riotAccounts } from '../db/schema.ts'

/**
 * The club's platform (matchdays.md §5.2, §8.1) — the region an enemy's op.gg/deeplol link needs.
 *
 * It is derived from the team's **own accounts**, because that is the honest source: a scrim opponent
 * plays on the server we play on, and nobody is going to type a region per matchday. That is also why
 * there is no `platform` column: a second place to state the same fact is a second place for it to be
 * wrong. (The shard segment in a pasted multisearch URL stays a *hint* — §5.2 — and is never used for
 * links, because `euw2` is not `euw1`.)
 */

/**
 * The most common platform among the given values, ignoring anything that is not one of ours.
 *
 * Deterministic on purpose: ties break **alphabetically**, so two page loads of the same team cannot
 * disagree about which server its enemies are linked on. No accounts at all → the default.
 */
export function majorityPlatform(values: readonly string[]): Platform {
  const counts = new Map<string, number>()
  for (const value of values) {
    if (!isPlatform(value)) continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }

  let best: Platform = DEFAULT_RIOT_PLATFORM
  let bestCount = 0
  for (const [platform, count] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (count > bestCount) {
      best = platform as Platform
      bestCount = count
    }
  }
  return best
}

/** The team's platform, read from its active members' accounts. */
export async function teamPlatform(db: Db, teamId: string): Promise<Platform> {
  const rows = await db
    .select({ platform: riotAccounts.platform })
    .from(riotAccounts)
    .innerJoin(memberships, eq(memberships.userId, riotAccounts.userId))
    .where(and(eq(memberships.teamId, teamId), eq(memberships.status, 'active')))

  return majorityPlatform(rows.map((row) => row.platform))
}
