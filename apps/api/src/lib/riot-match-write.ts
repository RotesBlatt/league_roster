import { isSummonersRift } from '@lol/shared'
import { eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { matches, matchParticipants } from '../db/schema.ts'
import type { RiotMatch } from '../riot/mappers.ts'

/**
 * The Riot writer into the fact table (match-history.md §4.4, §5.1, §5.5) — the second of the two
 * writers `manual-match-write.ts` opened the door for.
 *
 * Three invariants, each of which a naive implementation gets wrong:
 *
 * 1. **One row per game, not per account.** `UNIQUE ("riotMatchId")` plus `ON CONFLICT DO NOTHING`
 *    is the guarantee; the loop's `hasRiotMatch` probe is only the optimization that saves the
 *    detail request (§4.4). Two accounts that played the same Flex game therefore cost one fetch and
 *    one insert, and the second call returns `created: false` without writing anything.
 * 2. **Insert only, never update.** Nothing here can rewrite a stored row, so a late re-fetch cannot
 *    quietly replace facts somebody has already read — and it is why a manual row is untouched: this
 *    writer has no `WHERE`, so it cannot select one (§5.8).
 * 3. **`match_annotation` is not named in this file.** The note and the re-tag are behind a table
 *    the background job cannot reach, which is a structural guarantee rather than a discipline
 *    ("remember not to upsert that column") that the next `...spread` breaks (§5.5).
 *
 * The caller passes our shape (`RiotMatch`), never a Riot payload: `parseMatch` and `toRiotMatch`
 * already decided what is storable, including that the sides are 100/200 and the duration is in
 * seconds.
 */

export type StoreRiotMatchResult = {
  /** `false` means "this game was already stored" — a success, not a failure (§4.4). */
  created: boolean
  /**
   * Set when the game was deliberately **not** stored because it is not one we keep (§6), so the
   * caller can write it down and stop asking. Distinct from `created: false`, which means "we
   * already have it": one is a decision, the other is a no-op.
   */
  ignored: 'not_summoners_rift' | null
}

/**
 * "Do we already hold this game?" — the single most valuable request in the whole sync (§4.2).
 *
 * The loop asks this **before** `getMatch`, because a detail call we did not need is a call the
 * budget never gets back: a Flex game all five of our players saw costs one detail fetch, not five,
 * and re-running the same window costs none. `ON CONFLICT DO NOTHING` in `storeRiotMatch` still
 * makes a double write *safe*; this is what makes it *unnecessary*.
 *
 * A probe on the same unique index the conflict target uses, so it is a local index lookup and no
 * network at all. Deliberately a plain read: asking twice writes nothing and undoes nothing.
 *
 * A `manual` row never answers `true`, because it carries no `riotMatchId` (§5.8) — a hand-entered
 * scrim is not the Riot game we are about to fetch.
 */
export async function hasRiotMatch(db: Db, riotMatchId: string): Promise<boolean> {
  const rows = await db
    .select({ id: matches.id })
    .from(matches)
    .where(eq(matches.riotMatchId, riotMatchId))
    .limit(1)

  return rows.length > 0
}

export type StoreRiotMatchOptions = {
  /** Injected so `fetchedAt` is assertable without mocking the clock. */
  now?: Date
}

export async function storeRiotMatch(
  db: Db,
  match: RiotMatch,
  { now = new Date() }: StoreRiotMatchOptions = {},
): Promise<StoreRiotMatchResult> {
  /**
   * **Summoner's Rift only** (§6, decided 2026-11-29) — decided *here*, before any insert, and not
   * left to a constraint to refuse.
   *
   * Arena (`mapId: 30`) sends 18 participants with `participantId` up to 18, and
   * `match_participant.slot` is checked `between 1 and 10`: the insert threw, the throw reached
   * `unhandledRejection`, and the API died — every minute, because the game was never recorded. A
   * gate that runs first turns a crash into a decision. The refusal is returned, not thrown, so the
   * caller can remember it and never pay a detail call for that id again.
   */
  if (!isSummonersRift(match.mapId)) return { created: false, ignored: 'not_summoners_rift' }

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(matches)
      .values({
        // our own id: a Riot row has no natural key besides `riotMatchId`, which is the conflict
        // target below — and a manual row later linked to this game must keep *its* id (§5.8)
        id: crypto.randomUUID(),
        source: 'riot',
        riotMatchId: match.riotMatchId,
        platformId: match.platformId,
        gameStartAt: match.gameStartAt,
        gameEndAt: match.gameEndAt,
        durationSeconds: match.durationSeconds,
        queueId: match.queueId,
        gameType: match.gameType,
        gameVersion: match.gameVersion,
        fetchedAt: now,
        // nobody typed this in: ownership columns stay null on a synced row
        createdBy: null,
        createdByTeamId: null,
      })
      // the explicit target is the point: any *other* conflict (the id, say) must stay an error
      .onConflictDoNothing({ target: matches.riotMatchId })
      .returning({ id: matches.id })

    const matchId = inserted[0]?.id
    // the game (or a concurrent writer's copy of it) is already stored — participants included
    if (matchId === undefined) return { created: false, ignored: null }

    await tx.insert(matchParticipants).values(
      match.participants.map((participant) => ({
        id: crypto.randomUUID(),
        matchId,
        side: participant.side,
        slot: participant.slot,
        // a Riot row is attributed by puuid at query time (§5.2); `userId` is the manual row's way
        puuid: participant.puuid,
        userId: null,
        teamPosition: participant.teamPosition,
        championId: participant.championId,
        win: participant.win,
        kills: participant.kills,
        deaths: participant.deaths,
        assists: participant.assists,
        cs: participant.cs,
        goldEarned: participant.goldEarned,
        visionScore: participant.visionScore,
      })),
    )

    return { created: true, ignored: null }
  })
}
