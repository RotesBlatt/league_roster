import type { Platform } from '@lol/shared'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { matches, tournamentCodes, tournamentGames, tournaments } from '../db/schema.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import { budgeted } from './match-sync.ts'
import { hasRiotMatch, storeRiotMatch } from './riot-match-write.ts'

/**
 * The **exact join** (match-history.md §4.7): which games were played on one tournament code.
 *
 * `games/by-code` returns Riot's numeric game ids, and Riot's match id is `{PLATFORM}_{gameId}` — so
 * the whole thing is a string concatenation plus three rules:
 *
 * 1. **probe before fetching.** A tournament game is usually one of ours, so the account loop has
 *    already stored it; linking it must cost zero requests (§4.2, §4.4).
 * 2. **a tournament game is an ordinary match row.** We fetch and store it like any other game and
 *    then write the membership link — never a second copy, which would double-count it in every
 *    champion stat (§5.9).
 * 3. **the link is the idempotency.** `PRIMARY KEY (tournamentId, matchId)` plus
 *    `ON CONFLICT DO NOTHING`, so a code can be polled every cycle without growing the table.
 *
 * The prefix is **uppercased**: we store the platform as `euw1` (riot-api.md §2 keeps it lowercase
 * everywhere), while Riot's match ids are `EUW1_7123456789`. A lowercase prefix 404s, and the 404
 * looks exactly like "this game does not exist".
 */

export type LinkTournamentGamesInput = {
  db: Db
  riot: RiotClient
  bucket: TokenBucket
  tournamentId: string
  /** Riot's code string — the only way back to the games. */
  code: string
  now?: Date
  /** Injected so a test never waits on the budget. */
  sleep?: (ms: number) => Promise<void>
}

export type LinkTournamentGamesResult =
  | {
      ok: true
      /** Membership rows actually inserted. */
      linked: number
      /** Games already linked — a poll of a code that has not moved. */
      alreadyLinked: number
      /** Detail calls spent, i.e. games the account loop had not seen yet. */
      fetched: number
    }
  /** `forbidden` is the expected state for a code we cannot query — the caller degrades (§4.7). */
  | { ok: false; error: RiotError }

export async function linkTournamentGames({
  db,
  riot,
  bucket,
  tournamentId,
  code,
  now = new Date(),
  sleep,
}: LinkTournamentGamesInput): Promise<LinkTournamentGamesResult> {
  const [tournament] = await db
    .select({ platformId: tournaments.platformId })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .limit(1)

  if (tournament === undefined) return { ok: false, error: { kind: 'not_found' } }

  // the platform is the tournament's own, not the caller's: one source, so a code cannot be polled
  // on one region and stored against another
  const platform = tournament.platformId as Platform

  const listed = await budgeted(bucket, sleep, () =>
    riot.getGamesByCode({ platform, tournamentCode: code }),
  )
  // nothing is written and `lastCheckedAt` is not touched: we did not check, we were refused
  if (!listed.ok) return { ok: false, error: listed.error }

  const prefix = tournament.platformId.toUpperCase()
  let linked = 0
  let alreadyLinked = 0
  let fetched = 0

  for (const gameId of listed.gameIds) {
    const matchId = `${prefix}_${gameId}`

    if (!(await hasRiotMatch(db, matchId))) {
      const detail = await budgeted(bucket, sleep, () => riot.getMatch({ matchId, platform }))

      if (!detail.ok) {
        // Riot listed a game it will not serve: skip this one, keep the rest of the code usable
        if (detail.error.kind === 'not_found') continue
        return { ok: false, error: detail.error }
      }

      fetched += 1
      await storeRiotMatch(db, detail.match, { now })
    }

    // the link points at **our** match id, so it must be read back after a possible store
    const [match] = await db
      .select({ id: matches.id })
      .from(matches)
      .where(eq(matches.riotMatchId, matchId))
      .limit(1)

    if (match === undefined) continue

    const inserted = await db
      .insert(tournamentGames)
      .values({ tournamentId, matchId: match.id, tournamentCode: code })
      .onConflictDoNothing({
        target: [tournamentGames.tournamentId, tournamentGames.matchId],
      })
      .returning({ matchId: tournamentGames.matchId })

    if (inserted.length > 0) linked += 1
    else alreadyLinked += 1
  }

  // checked, and the newest id is what a later poll compares against — an empty list keeps the
  // previous id rather than writing 0
  const newest = listed.gameIds.length === 0 ? undefined : Math.max(...listed.gameIds)
  const checked = { lastCheckedAt: now }

  await db
    .update(tournamentCodes)
    .set(newest === undefined ? checked : { ...checked, lastGameId: newest })
    .where(and(eq(tournamentCodes.code, code), eq(tournamentCodes.tournamentId, tournamentId)))

  return { ok: true, linked, alreadyLinked, fetched }
}
