import { DEFAULT_RIOT_PLATFORM, type Platform, type TOURNAMENT_KINDS } from '@lol/shared'
import { desc, eq } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import type { Db } from '../db/index.ts'
import { tournamentCodes, tournaments } from '../db/schema.ts'
import type { TeamScope } from '../lib/team-db.ts'
import { createTournamentFromCode, deleteTournamentCode } from '../lib/tournament-write.ts'
import type { AuthPlugin } from '../plugins/auth.ts'
import type { Bus } from '../realtime/bus.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'

/** The projection read through `joinFrom`, named at the call site. */
type CodeRow = {
  tournamentId: string
  code: string
  lastCheckedAt: Date | null
  lastGameId: number | null
}

export type TournamentRouteDeps = {
  riot: RiotClient
  /** The shared budget: verifying a code is a Riot call like any other (§4.2). */
  bucket: TokenBucket
  bus: Bus
}

/**
 * A team's tournament codes (match-history.md §4.7).
 *
 * **Any member may record a code**, exactly like entering a match by hand (§10.14): the teammate who
 * knows the code is the one who wants those games to exist, and a captain-only form is a form that
 * does not get filled in. Reading is open to members too — "which codes are we polling?" is not a
 * secret.
 *
 * The shape is validated here only as far as *string vs not*; `createTournamentFromCode` owns the
 * semantics (which kinds exist, which platforms exist, whether the code is blank) and reports one
 * sentence per case — the same split as the manual-match route.
 */
export function createTournamentRoutes(
  db: Db,
  scope: TeamScope,
  authPlugin: AuthPlugin,
  deps: TournamentRouteDeps,
) {
  return (
    new Elysia({ prefix: '/tournaments' })
      .use(authPlugin)
      .get(
        '/',
        async ({ team }) => {
          const [rows, joined] = await Promise.all([
            scope(team).selectFrom(tournaments, undefined, {
              orderBy: [desc(tournaments.createdAt)],
            }),
            // `tournament_code` carries no `teamId`, so it is read **through** its tournament:
            // a join from a scoped table cannot widen the team, which is the whole point of the
            // handle — reading it directly would need a raw `Db` and a filter somebody could forget
            scope(team).joinFrom(
              tournaments,
              tournamentCodes,
              eq(tournamentCodes.tournamentId, tournaments.id),
              {
                tournamentId: tournaments.id,
                code: tournamentCodes.code,
                lastCheckedAt: tournamentCodes.lastCheckedAt,
                lastGameId: tournamentCodes.lastGameId,
              },
              { kind: 'inner', orderBy: [tournamentCodes.code] },
            ),
          ])

          // `joinFrom` leaves its row type opaque (the projection is the caller's), so the shape is
          // named here rather than guessed from `unknown`
          const codes = joined as CodeRow[]

          return {
            tournaments: rows.map((tournament) => ({
              id: tournament.id,
              name: tournament.name,
              kind: tournament.kind,
              platformId: tournament.platformId,
              /**
               * `lastCheckedAt === null` means we have never been able to query it — the UI reads
               * that as "Turnierdaten fehlen" rather than as a broken list (§4.7).
               */
              codes: codes
                .filter((code) => code.tournamentId === tournament.id)
                .map((code) => ({
                  code: code.code,
                  lastCheckedAt: code.lastCheckedAt?.toISOString() ?? null,
                  lastGameId: code.lastGameId,
                })),
            })),
          }
        },
        { teamMember: true },
      )
      .post(
        '/',
        async ({ body, team, me, status }) => {
          const result = await createTournamentFromCode({
            db,
            riot: deps.riot,
            bucket: deps.bucket,
            teamId: team.id,
            createdBy: me.id,
            code: body.code,
            kind: body.kind as (typeof TOURNAMENT_KINDS)[number],
            name: body.name ?? '',
            platform: (body.platform ?? DEFAULT_RIOT_PLATFORM) as Platform,
          })

          if (!result.ok) return status(result.status, { message: result.message })

          // `verified: false` is a stored code we could not confirm — the UI says so, and the row
          // starts working the day the key can query codes (§4.7)
          return status(201, {
            tournamentId: result.tournamentId,
            code: result.code,
            verified: result.verified,
          })
        },
        {
          teamMember: true,
          body: t.Object({
            code: t.String(),
            // the three words a code block can be; the lib still guards the value, because a
            // type is not a runtime check
            kind: t.String(),
            name: t.Optional(t.String()),
            platform: t.Optional(t.String()),
          }),
        },
      )
      /**
       * Removing a recorded code (§4.7) — the undo for a paste that was wrong.
       *
       * A **member** action, like recording one. It does not delete games: they fall back to their own
       * queue id, and the response says how many lost their label so the client can warn first and
       * explain after.
       */
      .delete(
        '/codes/:code',
        async ({ params: { code }, team, status }) => {
          const result = await deleteTournamentCode({ db, teamId: team.id, code })

          if (!result.ok) return status(404, { message: result.message })
          // unlinking changes the games' tournament tag; removing an empty code changes no game
          if (result.unlinkedGames > 0) {
            deps.bus.publish({ teamId: team.id, kind: 'match:games' })
          }

          return {
            unlinkedGames: result.unlinkedGames,
            removedTournament: result.removedTournament,
          }
        },
        {
          teamMember: true,
          // `slug` is in the schema because a route-level `params` validates **all** params, including
          // the ones the parent `/teams/:slug` group contributed — leaving it out is a 422, not a 404
          params: t.Object({ slug: t.String(), code: t.String() }),
        },
      )
  )
}

export type TournamentRoutes = ReturnType<typeof createTournamentRoutes>
