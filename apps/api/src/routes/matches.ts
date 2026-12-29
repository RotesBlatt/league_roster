import { BACKFILL_PRESETS, isBackfillGames } from '@lol/shared'
import { Elysia } from 'elysia'
import type { createDb, Db } from '../db/index.ts'
import type { MatchGamesPage } from '../db/schema.types.ts'
import { createManualMatch } from '../lib/manual-match-write.ts'
import { setMatchNote } from '../lib/match-annotation-write.ts'
import { runBackfill } from '../lib/match-backfill-run.ts'
import { loadBackfill, startBackfill } from '../lib/match-backfill-store.ts'
import { parseGamesQuery, readGames } from '../lib/match-read.ts'
import { refreshStateFor, runTeamRefresh } from '../lib/match-refresh-write.ts'
import type { AuthPlugin } from '../plugins/auth.ts'
import type { Bus } from '../realtime/bus.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'

type Client = ReturnType<typeof createDb>['client']

/**
 * What **Jetzt aktualisieren** needs (§4.6): the client (same key, same statuses), the bucket (the
 * *same* one the hourly loop spends, or two budgets would pretend to be one), and the postgres
 * handle, because the cycle lock lives on a reserved connection.
 */
export type MatchRouteDeps = {
  riot: RiotClient
  bucket: TokenBucket
  client: Client
  bus: Bus
}

/**
 * `GET /api/teams/:slug/matches` — the games list (match-history.md §9).
 *
 * A `member` right: seeing which games your teammates played is the point of the feature.
 *
 * No `TeamScope` here, and that is correct rather than an oversight: `match` has no `teamId` by
 * design (§5.2), so there is no tenant column to scope by. The team arrives through `team.id` and
 * becomes the *join* inside `readGames` — never a `WHERE` on the fact tables. The comment there is
 * where the rule lives.
 */
export function createMatchRoutes(db: Db, authPlugin: AuthPlugin, deps: MatchRouteDeps) {
  return (
    new Elysia({ prefix: '/matches' })
      .use(authPlugin)
      .get(
        '/',
        async ({ team, query, status }) => {
          const parsed = parseGamesQuery(query)
          if (!parsed.ok) return status(400, { message: parsed.message })

          const page: MatchGamesPage = await readGames(db, { teamId: team.id, ...parsed.value })
          return page
        },
        { teamMember: true },
      )
      /**
       * Enter a scrim by hand (§5.8). **Any member may enter, edit and delete** (§10.14, decided
       * 2026-11-27) — a teammate who played is the one who wants the row to exist, and a captain-only
       * form is a form that does not get filled in at 23:30.
       *
       * No `body` schema here on purpose: `validateManualMatch` owns the shape and reports **every**
       * problem at once, which an Elysia schema would turn into one message at a time.
       */
      .post(
        '/',
        async ({ team, body, me, status }) => {
          const result = await createManualMatch(db, {
            teamId: team.id,
            createdBy: me.id,
            body,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          deps.bus.publish({ teamId: team.id, kind: 'match:games' })

          return status(201, { matchId: result.matchId })
        },
        { teamMember: true },
      )
      /**
       * The manual note on one game (§5.5, §9). **Any member** may write it, like hand entry
       * (§10.14): a teammate who played is the one who wants the scrim written down.
       *
       * The note lives in `match_annotation`, per team — not on `match` — so the sync cannot overwrite
       * it. `setMatchNote` owns the rule that the match must be one this team actually played.
       *
       * No `body` schema on purpose: `normalizeMatchNote` reports the one useful sentence, and an
       * Elysia schema would turn a too-long note into a generic validation error.
       */
      .patch(
        '/:matchId/annotation',
        async ({ team, me, body, params, status }) => {
          const result = await setMatchNote(db, {
            matchId: params.matchId,
            teamId: team.id,
            userId: me.id,
            note: (body as { note?: unknown } | null)?.note,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          deps.bus.publish({ teamId: team.id, kind: 'match:games' })

          return { note: result.note }
        },
        { teamMember: true },
      )
      /**
       * **Jetzt aktualisieren** (§4.6). Hourly is the floor, not the ceiling: after a game somebody
       * wants it *now*.
       *
       * It is not a second code path — same walk, same bucket, same lock as the hourly cycle. Every
       * rule lives in `runTeamRefresh` and `manualRefreshState`; this route only decides status
       * codes, which is why it can be read at a glance:
       *
       * - `429` + `Retry-After` while the team's cooldown runs (**spent on attempt**, not success);
       * - `200 { started: false }` when a cycle already holds the lock — an answer, not a wait;
       * - `200 { started: true, partial }` when it ran, `partial` saying the cap was hit.
       *
       * The cooldown is the team's, not the caller's: the protected thing is one shared budget and
       * one shared dataset, so five members clicking in turn must not buy five refreshes.
       */
      .post(
        '/refresh',
        async ({ team, me, set, status }) => {
          const result = await runTeamRefresh({
            db,
            ...deps,
            teamId: team.id,
            userId: me.id,
          })

          if (!result.ok) {
            if (result.reason === 'running') return { started: false as const, reason: 'running' }

            set.headers['retry-after'] = String(result.retryAfterSeconds)
            return status(429, { retryAfterSeconds: result.retryAfterSeconds })
          }

          // a click that stored nothing changes no game row
          if (result.newMatches > 0) deps.bus.publish({ teamId: team.id, kind: 'match:games' })

          return {
            started: true as const,
            syncedAt: result.syncedAt.toISOString(),
            newMatches: result.newMatches,
            partial: result.partial,
          }
        },
        { teamMember: true },
      )
      /**
       * The button's state (§9): whether it may be pressed, when it last ran and how that went.
       *
       * Read separately so a page reload does not reset the countdown in the UI while the server
       * still refuses — the disabled button is a hint, the `429` above is the rule.
       */
      .get('/refresh', async ({ team }) => refreshStateFor(db, team.id), { teamMember: true })
      /**
       * **Vergangene Spiele nachladen** (§4.5) — a new team's stats page is empty on day one, so a
       * captain can ask for the last N games of every active member's accounts.
       *
       * **Captain only**, which is the one thing that differs from the refresh button beside it: the
       * refresh button spends one cycle on a game somebody just played, while this spends the same
       * shared budget on the team's whole history. It is a team decision because no member can make
       * it for the other nine.
       *
       * `202` because the work is **behind** the response: 20 games × 10 accounts can be four
       * minutes of the rate budget (§4.2), which is longer than a request may live. The page reads
       * the progress from the `GET` below; nothing here waits on a walk.
       *
       * `409` is the honest answer to both refusals — `running` (a second click cannot buy a second
       * walk of the same roster) and `no_accounts` (nothing to walk, so nothing is written).
       */
      .post(
        '/backfill',
        async ({ team, me, body, status }) => {
          const games = (body as { games?: unknown } | null)?.games

          if (typeof games !== 'number' || !isBackfillGames(games)) {
            // listed from the shared array, so the sentence cannot drift from the rule
            return status(400, { message: `games must be one of ${BACKFILL_PRESETS.join(', ')}` })
          }

          const result = await startBackfill(db, { teamId: team.id, userId: me.id, games })
          if (!result.ok) return status(409, { reason: result.reason })
          // the run is now visible as `running` to everyone reading the backfill state
          deps.bus.publish({ teamId: team.id, kind: 'match:games' })

          /**
           * **Start it now** (§4.5), without awaiting.
           *
           * The minute timer would pick the run up within 60 s, and that is the safety net — but a
           * captain who clicks and sees `0 / 10` for a minute concludes nothing happened. The walk
           * can be minutes of rate budget (§4.2), which no request may wait for, so this is fired and
           * forgotten: the answer above already said how many accounts were queued.
           *
           * A failure here needs no handling. The request row and its pending accounts survive, so
           * the timer retries within the minute, and whatever went wrong is already written on the
           * account row as `lastError` by `recordBackfillAccount` — there is nobody left to tell.
           */
          void runBackfill({
            db,
            client: deps.client,
            riot: deps.riot,
            bucket: deps.bucket,
            teamId: team.id,
            bus: deps.bus,
          }).catch(() => undefined)

          return status(202, { queued: true as const, games, accounts: result.accounts })
        },
        { teamCaptain: true },
      )
      /**
       * The backfill's state (§4.5): the amount, whether it is over, and how many accounts are left.
       *
       * **Any member may read it** — watching `7 / 10` count up is how a team knows the empty page is
       * filling, and unlike starting a run this spends nothing.
       *
       * `{ backfill: null }` rather than a fabricated request: a team that never asked has not asked.
       */
      .get('/backfill', async ({ team }) => ({ backfill: await loadBackfill(db, team.id) }), {
        teamMember: true,
      })
  )
}

export type MatchRoutes = ReturnType<typeof createMatchRoutes>
