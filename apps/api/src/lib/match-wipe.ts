import { count } from 'drizzle-orm'
import type { PgTable } from 'drizzle-orm/pg-core'
import type { Db } from '../db/index.ts'
import {
  matchAnnotations,
  matchBackfillAccounts,
  matchBackfills,
  matches,
  matchParticipants,
  matchRaw,
  matchSkips,
  tournamentGames,
} from '../db/schema.ts'

/**
 * "Delete the games, keep the team" — the maintenance path behind `bun run db:wipe:matches`.
 *
 * **This is global, not per team.** A game belongs to Riot, not to a tenant (match-history.md §5.2):
 * there is no `teamId` on `match`, and which team may see one is decided by the join at read time.
 * There is therefore no such thing as "this team's games" to delete — the real question a caller has
 * when it reaches for this function is the *dataset*, which is shared.
 *
 * What goes, and why each one is a fact *about a game*:
 *
 * - `match` — and with it, by cascade: `match_participant`, `match_raw`, `match_annotation`,
 *   `tournament_game`. No manual `DELETE` for those four: repeating the schema's cascade list here
 *   would be a second copy of the rule that can drift from the first.
 * - `match_skip` — keyed by Riot's id with **no** foreign key to `match`. Must be here explicitly:
 *   a skip left behind is a game that will never be re-fetched, so "start fresh" would silently
 *   start stale.
 * - `match_backfill` (+ `match_backfill_account`, cascading) — progress of "load the last N games".
 *   Left behind, a finished run is a `doneAt` over an empty table and the next request is a no-op;
 *   the fresh start would be blocked by a flag describing a dataset that no longer exists.
 *
 * What stays, because it is not about a game: teams, members, `riot_account`, tournaments and their
 * codes, the champion cache, and **`account_sync`**. The cursor is safe to keep precisely because the
 * captain's backfill walks with `since: null` (match-history.md §4.5) — it does not consult
 * `newestMatchStartAt`, so a wipe followed by a backfill re-reads games that the hourly loop alone
 * would consider already seen. `match_refresh` (the cooldown) stays for the same reason it exists:
 * it protects a shared budget, not a game.
 *
 * One transaction: a wipe that failed halfway would leave a dataset with a quarter of its games, and
 * `ON CONFLICT DO NOTHING` would then keep whichever half won. The counts are read **before** the
 * deletes, inside the same transaction, so the number reported is the number that was actually
 * removed rather than a re-count of a table something else could have touched.
 */
export type MatchWipeCounts = {
  matches: number
  participants: number
  payloads: number
  annotations: number
  tournamentGames: number
  skips: number
  backfills: number
  backfillAccounts: number
}

export async function wipeMatches(db: Db): Promise<MatchWipeCounts> {
  return db.transaction(async (tx) => {
    const size = async (table: PgTable): Promise<number> => {
      const [row] = await tx.select({ rows: count() }).from(table)
      return row?.rows ?? 0
    }

    const counts: MatchWipeCounts = {
      matches: await size(matches),
      participants: await size(matchParticipants),
      payloads: await size(matchRaw),
      annotations: await size(matchAnnotations),
      tournamentGames: await size(tournamentGames),
      skips: await size(matchSkips),
      backfills: await size(matchBackfills),
      backfillAccounts: await size(matchBackfillAccounts),
    }

    // guard rows first: they are what would otherwise make the next sync believe it is finished
    await tx.delete(matchSkips)
    await tx.delete(matchBackfills)
    // and the games themselves, which cascade to participants, payloads, notes and tournament links
    await tx.delete(matches)

    return counts
  })
}
