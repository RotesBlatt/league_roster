import { Elysia } from 'elysia'
import type { Db } from '../db/index.ts'
import { readHeadToHead, setOpponentNote } from '../lib/opponents.ts'
import type { AuthPlugin } from '../plugins/auth.ts'

/**
 * The opponent side of matchdays (matchdays.md §9, §11): the head-to-head view and the accumulating
 * scouting note. A `member` right — scouting is what the team does together, not an admin task (§12).
 *
 * Every query carries `teamId` from the session's membership, so an opponent id from another team is
 * absent and answers 404, never 403.
 */
export function createOpponentRoutes(db: Db, authPlugin: AuthPlugin) {
  return (
    new Elysia({ prefix: '/opponents' })
      .use(authPlugin)
      .get(
        '/:id',
        async ({ team, params, status }) => {
          const result = await readHeadToHead(db, { teamId: team.id, opponentId: params.id })
          if (!result.ok) return status(result.status, { message: result.message })

          // the record, the knowledge and the history — one request for the whole page (§11)
          return {
            opponent: result.opponent,
            summary: result.summary,
            matchdays: result.matchdays,
          }
        },
        { teamMember: true },
      )
      /**
       * `opponent.note` (§9). No body schema on purpose: `setOpponentNote` owns the trim/clear rule and
       * reports the one useful sentence, like the other partial validators here.
       */
      .patch(
        '/:id',
        async ({ team, params, body, status }) => {
          const result = await setOpponentNote(db, {
            teamId: team.id,
            opponentId: params.id,
            note: (body as { note?: unknown } | null)?.note,
          })
          if (!result.ok) return status(result.status, { message: result.message })

          return { note: result.note }
        },
        { teamMember: true },
      )
  )
}
