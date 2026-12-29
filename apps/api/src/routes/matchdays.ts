import {
  deriveOutcome,
  deriveScore,
  MATCHDAY_TYPES,
  type MultisearchResult,
  parseAccountList,
  parseMultisearch,
  sortEnemyPlayers,
} from '@lol/shared'
import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import type { Db } from '../db/index.ts'
import { enemyPlayers, matchdays, matchGames, opponents } from '../db/schema.ts'
import { importEnemyPlayers, updateEnemyPlayer, validateEnemyPatch } from '../lib/enemy-import.ts'
import {
  addGame,
  createMatchday,
  deleteMatchday,
  parseMatchdayListQuery,
  recordGame,
  updateMatchday,
  validateGamePatch,
  validateMatchdayBody,
  validateMatchdayPatch,
} from '../lib/matchday-write.ts'
import type { TeamScope } from '../lib/team-db.ts'
import { teamPlatform } from '../lib/team-platform.ts'
import { todayInZone } from '../planner/week.ts'
import type { AuthPlugin } from '../plugins/auth.ts'
import type { Bus } from '../realtime/bus.ts'

/**
 * The matchday fixture routes (matchdays.md §14). The path is `matchdays`, not `matches`:
 * `/api/teams/:slug/matches` belongs to match-history — two features, one word, and the seam
 * (§2) is written into the URL itself.
 *
 * This chunk is the reads and the create. Any member creates (§12): the fixture is team work,
 * not an admin task. The score is **derived** from the game rows (§4), never stored.
 *
 * The detail path is under the team slug like every tenant route (§12 of multi-team): a match id
 * from another team has no row inside this scope, so it 404s without confirming existence.
 */
/**
 * Shape rules live in the schema, like the other nine route files: the enum, the date pattern,
 * the wall-clock range and the series lengths are all 422s. What stays in `lib/matchday-write.ts`
 * is the one cross-field rule (type "other" needs a label) and the trim of the opponent name.
 *
 * `t.UnionEnum` with `default: undefined`, per `lib/validate.ts`: the hard-coded first-value
 * default would otherwise be injected into any object that omits the field.
 */
const matchdayBody = t.Object({
  opponentName: t.String({ minLength: 1 }),
  type: t.UnionEnum(MATCHDAY_TYPES, { default: undefined }),
  typeLabel: t.Optional(t.Union([t.String(), t.Null()])),
  playDate: t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }),
  startMinute: t.Integer({ minimum: 0, maximum: 1440 }),
  bestOf: t.UnionEnum([1, 2, 3, 4, 5, 7], { default: undefined }),
  multisearchUrl: t.Optional(t.Union([t.String(), t.Null()])),
  draftUrl: t.Optional(t.Union([t.String(), t.Null()])),
  note: t.Optional(t.Union([t.String(), t.Null()])),
})

export function createMatchdayRoutes(db: Db, scope: TeamScope, authPlugin: AuthPlugin, bus: Bus) {
  return (
    new Elysia({ prefix: '/matchdays' })
      .use(authPlugin)
      .get(
        '/',
        async ({ team, query, status }) => {
          /**
           * The archive view (§10.4, §14). Unfiltered when no filter is given: the SPA owns the
           * "last 90 days" default, because that is a view decision and it belongs in the URL.
           */
          const parsed = parseMatchdayListQuery(query)
          if (!parsed.ok) return status(parsed.status, { message: parsed.message })
          const filter = and(
            parsed.value.type === undefined ? undefined : eq(matchdays.type, parsed.value.type),
            parsed.value.from === undefined
              ? undefined
              : gte(matchdays.playDate, parsed.value.from),
            parsed.value.to === undefined ? undefined : lte(matchdays.playDate, parsed.value.to),
          )

          const rows = await scope(team).selectFrom(matchdays, filter, {
            orderBy: [desc(matchdays.playDate), desc(matchdays.startMinute)],
          })
          /**
           * The team's today, computed server-side (§7). The SPA's "last 90 days" default must be
           * built from this, never from `Date.now()` in the browser — the same reason the planner's
           * weeks are derived here. `todayInZone` is the one implementation of "where is it today".
           */
          const today = todayInZone(new Date(), team.timezone)
          if (rows.length === 0) return { today, matchdays: [] }

          const [opponentRows, gameRows] = await Promise.all([
            db
              .select({ id: opponents.id, name: opponents.name })
              .from(opponents)
              .where(
                inArray(
                  opponents.id,
                  rows.map((row) => row.opponentId),
                ),
              ),
            db
              .select()
              .from(matchGames)
              .where(
                inArray(
                  matchGames.matchId,
                  rows.map((row) => row.id),
                ),
              ),
          ])

          const opponentName = new Map(opponentRows.map((row) => [row.id, row.name]))
          const gamesOf = new Map<string, typeof gameRows>()
          for (const game of gameRows) {
            const bucket = gamesOf.get(game.matchId)
            if (bucket) bucket.push(game)
            else gamesOf.set(game.matchId, [game])
          }

          return {
            today,
            matchdays: rows.map((row) => {
              const games = gamesOf.get(row.id) ?? []
              return {
                ...row,
                opponentName: opponentName.get(row.opponentId) ?? null,
                score: deriveScore(games),
                outcome: deriveOutcome(row, games),
              }
            }),
          }
        },
        { teamMember: true },
      )
      .get(
        '/:matchId',
        async ({ team, params, status }) => {
          const [matchday] = await scope(team).selectFrom(
            matchdays,
            eq(matchdays.id, params.matchId),
          )
          if (!matchday) return status(404, { message: 'No such matchday.' })

          const [opponent, games, enemy, platform] = await Promise.all([
            db
              .select({
                name: opponents.name,
                note: opponents.note,
                multisearchUrl: opponents.multisearchUrl,
              })
              .from(opponents)
              .where(eq(opponents.id, matchday.opponentId))
              .then((rows) => rows[0]),
            db
              .select()
              .from(matchGames)
              .where(eq(matchGames.matchId, matchday.id))
              .orderBy(asc(matchGames.idx)),
            db.select().from(enemyPlayers).where(eq(enemyPlayers.matchId, matchday.id)),
            /** §8.1: the region the per-player op.gg/deeplol links need, from our own accounts */
            teamPlatform(db, team.id),
          ])

          return {
            matchday: {
              ...matchday,
              opponentName: opponent?.name ?? null,
              /** the accumulating scouting knowledge (§9) — lives with the opponent, not the day */
              opponentNote: opponent?.note ?? null,
              /** §9: the opponent's link outlives one matchday, so the import box can collapse */
              opponentMultisearchUrl: opponent?.multisearchUrl ?? null,
              platform,
              score: deriveScore(games),
              outcome: deriveOutcome(matchday, games),
              games,
              /** §6: ROLES order, unassigned, subs, coach — sorted here so the SPA cannot drift */
              enemyPlayers: sortEnemyPlayers(enemy),
            },
          }
        },
        { teamMember: true },
      )
      /**
       * Metadata, notes, URLs and the archive flag (§12). The permission split — anyone edits a live
       * matchday, creator-or-captain archives it — lives in `@lol/shared` and is applied by
       * `updateMatchday`, so this handler stays a status-code decision.
       *
       * No `body` schema on purpose, like the create: the partial validator has to tell *omitted*
       * from *cleared*, and it reports every problem in one sentence instead of one at a time.
       */
      .patch(
        '/:matchId',
        async ({ team, me, body, params, status }) => {
          const parsed = validateMatchdayPatch(body)
          if (!parsed.ok) return status(parsed.status, { message: parsed.message })

          const result = await updateMatchday(db, {
            teamId: team.id,
            userId: me.id,
            isCaptain: me.role === 'captain',
            matchdayId: params.matchId,
            patch: parsed.value,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          bus.publish({ teamId: team.id, kind: 'matchdays' })

          return { matchday: result.matchday }
        },
        { teamMember: true },
      )
      /**
       * Delete a matchday (§12): creator or captain, because it takes the game rows and the enemy
       * roster with it. `deleteMatchday` owns the rule; a foreign team is a 404, not a 403.
       */
      .delete(
        '/:matchId',
        async ({ team, me, params, status }) => {
          const result = await deleteMatchday(db, {
            teamId: team.id,
            userId: me.id,
            isCaptain: me.role === 'captain',
            matchdayId: params.matchId,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          bus.publish({ teamId: team.id, kind: 'matchdays' })

          return { deleted: true }
        },
        { teamMember: true },
      )
      /**
       * Record one game (§2.1, §12): result, side, VOD, timestamp note. Any member — this happens at
       * 23:40 on a phone, and a captain-only guard means it never gets recorded.
       *
       * No `body` schema on purpose, like `matches.ts`'s manual form: `validateGamePatch` owns the shape
       * and has to tell *omitted* from *cleared* (`{ side: null }` clears, `{}` leaves alone).
       */
      .patch(
        '/:matchId/games/:gameId',
        async ({ team, me, body, params, status }) => {
          const parsed = validateGamePatch(body)
          if (!parsed.ok) return status(parsed.status, { message: parsed.message })

          const result = await recordGame(db, {
            teamId: team.id,
            matchdayId: params.matchId,
            gameId: params.gameId,
            recordedBy: me.id,
            isCaptain: me.role === 'captain',
            patch: parsed.value,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          bus.publish({ teamId: team.id, kind: 'matchdays' })

          return { game: result.game }
        },
        { teamMember: true },
      )
      /**
       * The multisearch import (§5): the shared parser runs here, so the API applies exactly what the
       * SPA previewed. Two inputs, one normalisation — the pasted op.gg URL, or a plain list of
       * `Name#TAG` lines (what people have after asking in Discord, §17.3).
       *
       * This is a draft, never a commit (§5.3): rows are added, a vanished account is ignored, and a
       * role a human assigned is never overwritten.
       */
      .post(
        '/:matchId/enemy-players/import',
        async ({ team, me, body, params, status }) => {
          const input = (body ?? {}) as { multisearchUrl?: unknown; accounts?: unknown }
          let parsed: MultisearchResult
          if (typeof input.multisearchUrl === 'string' && input.multisearchUrl.trim() !== '') {
            parsed = parseMultisearch(input.multisearchUrl)
          } else if (typeof input.accounts === 'string' && input.accounts.trim() !== '') {
            parsed = parseAccountList(input.accounts)
          } else {
            return status(400, { message: 'A multisearchUrl or a list of accounts is required.' })
          }
          if ('error' in parsed) return status(400, { message: parsed.error })

          const result = await importEnemyPlayers(db, {
            teamId: team.id,
            userId: me.id,
            isCaptain: me.role === 'captain',
            matchdayId: params.matchId,
            accounts: parsed.accounts,
            // §5.1: stored verbatim, only when a URL is what was pasted
            multisearchUrl:
              typeof input.multisearchUrl === 'string' ? input.multisearchUrl.trim() : undefined,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          bus.publish({ teamId: team.id, kind: 'matchdays' })

          return {
            added: result.added,
            kept: result.kept,
            ignored: result.ignored,
            warnings: parsed.warnings,
          }
        },
        { teamMember: true },
      )
      /**
       * Role, kind and the "not a player" flag (§5.4, §6). Any member assigns (§12) — the link carries
       * no roles, and roles cannot be inferred from a Riot ID, so a human held the pen.
       */
      .patch(
        '/:matchId/enemy-players/:playerId',
        async ({ team, me, body, params, status }) => {
          const parsed = validateEnemyPatch(body)
          if (!parsed.ok) return status(parsed.status, { message: parsed.message })

          const result = await updateEnemyPlayer(db, {
            teamId: team.id,
            userId: me.id,
            isCaptain: me.role === 'captain',
            matchdayId: params.matchId,
            playerId: params.playerId,
            patch: parsed.value,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          bus.publish({ teamId: team.id, kind: 'matchdays' })

          return { player: result.player }
        },
        { teamMember: true },
      )
      /**
       * Add one game row (§4): `bestOf` was typed wrong, or the series ran longer. The loser of a
       * simultaneous add gets a 409 from `addGame` (§12) — no client-side coordination.
       */
      .post(
        '/:matchId/games',
        async ({ team, me, body, params, status }) => {
          const idx = (body as { idx?: unknown } | null | undefined)?.idx
          const result = await addGame(db, {
            teamId: team.id,
            userId: me.id,
            isCaptain: me.role === 'captain',
            matchdayId: params.matchId,
            idx,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          bus.publish({ teamId: team.id, kind: 'matchdays' })

          return status(201, { idx: result.idx })
        },
        { teamMember: true },
      )
      .post(
        '/',
        async ({ team, me, body, status }) => {
          const parsed = validateMatchdayBody(body)
          if (!parsed.ok) return status(400, { message: parsed.message })

          const result = await createMatchday(db, {
            team,
            createdBy: me.id,
            value: parsed.value,
          })
          if (!result.ok) return status(result.status, { message: result.message })
          bus.publish({ teamId: team.id, kind: 'matchdays' })

          return status(201, { matchdayId: result.matchdayId })
        },
        { teamMember: true, body: matchdayBody },
      )
  )
}
