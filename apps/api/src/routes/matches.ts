import { Elysia } from 'elysia'
import type { createDb, Db } from '../db/index.ts'
import type { MatchGamesPage } from '../db/schema.types.ts'
import { createManualMatch } from '../lib/manual-match-write.ts'
import { parseGamesQuery, readGames } from '../lib/match-read.ts'
import { refreshStateFor, runTeamRefresh } from '../lib/match-refresh-write.ts'
import type { AuthPlugin } from '../plugins/auth.ts'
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

          return status(201, { matchId: result.matchId })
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
  )
}

export type MatchRoutes = ReturnType<typeof createMatchRoutes>
