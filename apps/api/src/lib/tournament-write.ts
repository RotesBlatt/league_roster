import { isPlatform, type Platform, TOURNAMENT_KINDS, type TournamentKind } from '@lol/shared'
import { and, count, eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { matches, tournamentCodes, tournamentGames, tournaments } from '../db/schema.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import { budgeted } from './match-sync.ts'
import { uniqueViolation } from './pg-errors.ts'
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
      await storeRiotMatch(db, detail.match, { now, raw: detail.raw })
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

export type CreateTournamentFromCodeInput = {
  db: Db
  riot: RiotClient
  bucket: TokenBucket
  teamId: string
  createdBy: string
  /** What the captain pasted — Riot's code for a league block, or one they were handed. */
  code: string
  kind: TournamentKind
  name: string
  platform: Platform
  now?: Date
  sleep?: (ms: number) => Promise<void>
}

export type CreateTournamentFromCodeResult =
  | { ok: true; tournamentId: string; code: string; verified: boolean }
  /** `409` is "this code is already recorded"; `422` is "this is not a code we can accept". */
  | { ok: false; status: 409 | 422; message: string }

/** The Riot error kinds that mean "we cannot ask", as opposed to "this code does not exist". */
const CANNOT_ASK = new Set(['forbidden', 'rate_limited', 'unavailable', 'timeout'])

/**
 * Ingests a code the league handed out (match-history.md §4.7, §10.12) — the useful half of the
 * tournament idea, since minting our own codes can wait.
 *
 * Two answers, and the difference is the design:
 *
 * - **Riot says the code does not exist → `422`.** A typo must not become a tournament that silently
 *   never produces games, and "check the code" is a sentence the captain can act on.
 * - **Riot cannot be asked → still stored, `verified: false`.** No provider registered, an expired
 *   key, an outage: those are *our* problems, and refusing the code would make the captain wait on
 *   an operator. The row starts producing games the day the key can query it (§4.7).
 *
 * The code is the primary key of `tournament_code`, so "one code, one tournament" is the database's
 * rule as well as this function's — the pre-check is only there to give a sentence instead of a 500,
 * and the conflict clause covers the race.
 */
export async function createTournamentFromCode({
  db,
  riot,
  bucket,
  teamId,
  createdBy,
  code: rawCode,
  kind,
  name,
  platform,
  now = new Date(),
  sleep,
}: CreateTournamentFromCodeInput): Promise<CreateTournamentFromCodeResult> {
  const code = rawCode.trim()

  if (code.length === 0) return { ok: false, status: 422, message: 'Enter a tournament code' }
  if (!(TOURNAMENT_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, status: 422, message: 'Unknown tournament kind' }
  }
  if (!isPlatform(platform)) {
    return { ok: false, status: 422, message: 'Unknown platform' }
  }

  const [existing] = await db
    .select({ tournamentId: tournamentCodes.tournamentId })
    .from(tournamentCodes)
    .where(eq(tournamentCodes.code, code))
    .limit(1)

  if (existing !== undefined) {
    return { ok: false, status: 409, message: 'This code is already recorded' }
  }

  const checked = await budgeted(bucket, sleep, () =>
    riot.getCode({ platform, tournamentCode: code }),
  )

  // the one refusal: Riot answered, and the answer was "no such code"
  if (!checked.ok && checked.error.kind === 'not_found') {
    return { ok: false, status: 422, message: 'Riot does not know this code' }
  }
  const verified = checked.ok
  if (!checked.ok && !CANNOT_ASK.has(checked.error.kind)) {
    // `bad_request` is the only remaining kind, and it is the captain's typo after all
    return { ok: false, status: 422, message: 'Riot rejected this code' }
  }

  const tournamentId = crypto.randomUUID()
  const tournamentName = name.trim().length > 0 ? name.trim() : `Tournament ${code}`

  try {
    await db.transaction(async (tx) => {
      await tx.insert(tournaments).values({
        id: tournamentId,
        teamId,
        // we did not mint it: Riot's ids genuinely do not exist for a league's code (§10.12)
        providerId: null,
        riotTournamentId: null,
        name: tournamentName,
        platformId: platform,
        kind,
        createdBy,
        createdAt: now,
      })
      await tx.insert(tournamentCodes).values({ code, tournamentId, platformId: platform })
    })
  } catch (error) {
    // the race the pre-check cannot close: somebody recorded it between the select and the insert
    if (uniqueViolation(error) !== null) {
      return { ok: false, status: 409, message: 'This code is already recorded' }
    }
    throw error
  }

  return { ok: true, tournamentId, code, verified }
}

export type DeleteTournamentCodeInput = {
  db: Db
  /** The team whose page this is — the guard resolved it, never the body. */
  teamId: string
  code: string
}

export type DeleteTournamentCodeResult =
  | {
      ok: true
      /** Games that lose their tournament label — they stay, they just become `classifyQueue` again. */
      unlinkedGames: number
      /** True when that was the tournament's last code, so the shell went with it. */
      removedTournament: boolean
    }
  | { ok: false; message: string }

/**
 * Removes one recorded code (match-history.md §4.7).
 *
 * Codes get pasted wrong, and a wrong label corrupts the whole team's stats — so this is the undo.
 * Three things it deliberately does **not** do:
 *
 * - **it does not delete games.** A `match` belongs to Riot (§5.2); the link is our bookkeeping, so
 *   the game simply falls back to its own queue id and stops being called "Tournament";
 * - **it does not touch other codes' links.** A series can span several codes, and each game is
 *   linked *by* the code that produced it, so one deletion cannot unlink another's games;
 * - **it does not leave an empty shell.** The tournament goes when its last code does, or the list
 *   accumulates rows nobody can use.
 *
 * The team predicate is on the **tournament**, not the code: `tournament_code` has no `teamId`, and a
 * code belonging to another team must be indistinguishable from one that does not exist.
 */
export async function deleteTournamentCode({
  db,
  teamId,
  code,
}: DeleteTournamentCodeInput): Promise<DeleteTournamentCodeResult> {
  const [found] = await db
    .select({ tournamentId: tournamentCodes.tournamentId })
    .from(tournamentCodes)
    .innerJoin(tournaments, eq(tournaments.id, tournamentCodes.tournamentId))
    .where(and(eq(tournamentCodes.code, code), eq(tournaments.teamId, teamId)))
    .limit(1)

  if (found === undefined) return { ok: false, message: 'No such code' }

  const [linked] = await db
    .select({ value: count() })
    .from(tournamentGames)
    .where(eq(tournamentGames.tournamentCode, code))

  const removedTournament = await db.transaction(async (tx) => {
    // the links go with the code: `tournament_game.tournamentCode` cascades (§4.7's PK is the pair,
    // but the code is what produced the membership)
    await tx.delete(tournamentCodes).where(eq(tournamentCodes.code, code))

    const [left] = await tx
      .select({ value: count() })
      .from(tournamentCodes)
      .where(eq(tournamentCodes.tournamentId, found.tournamentId))

    if ((left?.value ?? 0) > 0) return false

    await tx.delete(tournaments).where(eq(tournaments.id, found.tournamentId))
    return true
  })

  return { ok: true, unlinkedGames: Number(linked?.value ?? 0), removedTournament }
}
