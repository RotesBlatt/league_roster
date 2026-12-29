import { DEFAULT_RIOT_PLATFORM, isPlatform } from '@lol/shared'
import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import type { Db } from '../db/index.ts'
import { accountSyncs, rankHistory, riotAccounts } from '../db/schema.ts'
import type { Logger } from '../lib/log/logger.ts'
import { noopLogger } from '../lib/log/noop.ts'
import { uniqueViolation } from '../lib/pg-errors.ts'
import {
  normalizeRiotAccountId,
  RIOT_GAME_NAME_MAX,
  RIOT_TAG_LINE_MAX,
  snapshotFields,
  toRiotAccountDto,
} from '../lib/riot-accounts.ts'
import { listTeamsForUser } from '../lib/teams.ts'
import type { AuthPlugin } from '../plugins/auth.ts'
import type { Bus } from '../realtime/bus.ts'
import type { RiotClient } from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import type { Throttle } from '../riot/throttle.ts'

const accountBody = t.Object({
  gameName: t.String({ maxLength: RIOT_GAME_NAME_MAX }),
  tagLine: t.String({ maxLength: RIOT_TAG_LINE_MAX }),
  /** Optional so the first-login form keeps working; the default is `euw1`. */
  platform: t.Optional(t.String({ maxLength: 8 })),
})

const RIOT_ID_TAKEN = { message: 'This Riot ID is already on your profile' }
const NOT_FOUND = { message: 'Account not found' }
const TOO_MANY = 'Too many Riot checks — try again in a moment'

/**
 * One status, one sentence (riot-api.md §6). Since `puuid` is required, every failure here is a
 * refusal: a typo points at the form, a dead key or a dead socket says "try again" because the
 * account cannot be stored without Riot's answer.
 */
const SENTENCES: Record<RiotError['kind'], { status: number; message: string }> = {
  not_found: {
    status: 404,
    message: 'No such Riot ID on that platform — check name, tag and platform',
  },
  bad_request: { status: 422, message: 'Riot rejected that Riot ID' },
  rate_limited: { status: 429, message: TOO_MANY },
  forbidden: { status: 503, message: 'Riot check is unavailable — try again in a moment' },
  unavailable: { status: 503, message: 'Riot check is unavailable — try again in a moment' },
  timeout: { status: 503, message: 'Riot check is unavailable — try again in a moment' },
}

/** The unique index that guards `(userId, gameName, tagLine)`. */
const RIOT_ID_INDEX = 'riot_account_userId_riot_id_idx'

/**
 * A player's League accounts. Global and player-owned, like the profile next to it: no team in
 * the path, and `{ auth: true }` so a signed-in user with no team can still add one.
 *
 * Two writes need a transaction, not because they are long but because they read-then-write:
 * "is this the first account?" on create, and "was that the main?" on delete. Both take a row
 * lock on the player (`select … for update`) so two simultaneous requests cannot both answer
 * "yes" and end up with two mains.
 */
export function createRiotAccountRoutes(
  db: Db,
  riot: RiotClient,
  throttle: Throttle,
  authPlugin: AuthPlugin,
  bus: Bus,
  requestLogger?: (request: Request) => Logger,
) {
  /** The account list and its main flag show on every team's roster. */
  const publishRoster = async (userId: string) => {
    const teams = await listTeamsForUser(db, userId)
    for (const team of teams) bus.publish({ teamId: team.id, kind: 'roster' })
  }

  /** Serialises account writes per player; the lock is released when the transaction ends. */
  const lockPlayer = (tx: Parameters<Parameters<Db['transaction']>[0]>[0], userId: string) =>
    tx.execute(sql`select id from "user" where id = ${userId} for update`)

  return new Elysia({ prefix: '/me/riot-accounts' })
    .use(authPlugin)
    .get(
      '/',
      async ({ me }) => {
        const rows = await db
          .select({ account: riotAccounts, lastError: accountSyncs.lastError })
          .from(riotAccounts)
          // the sync row is the only place "Riot cannot read this puuid" is written; a missing row is
          // "never failed", not an error (§B3)
          .leftJoin(accountSyncs, eq(accountSyncs.riotAccountId, riotAccounts.id))
          // a removed account is archived, not gone (§5.6) — it simply stops being listed
          .where(and(eq(riotAccounts.userId, me.id), isNull(riotAccounts.archivedAt)))
          // main first, then oldest first: the list is stable, not insertion-random
          .orderBy(desc(riotAccounts.isMain), asc(riotAccounts.createdAt), asc(riotAccounts.id))

        return rows.map((row) => toRiotAccountDto(row.account, row.lastError))
      },
      { auth: true },
    )
    .get(
      '/:id/rank-history',
      async ({ params: { id }, me, status }) => {
        const [account] = await db
          .select({ id: riotAccounts.id })
          .from(riotAccounts)
          .where(
            and(
              eq(riotAccounts.id, id),
              eq(riotAccounts.userId, me.id),
              isNull(riotAccounts.archivedAt),
            ),
          )
          .limit(1)

        if (!account) return status(404, NOT_FOUND)

        const rows = await db
          .select({
            queue: rankHistory.queue,
            tier: rankHistory.tier,
            division: rankHistory.division,
            lp: rankHistory.lp,
            recordedAt: rankHistory.recordedAt,
          })
          .from(rankHistory)
          .where(eq(rankHistory.riotAccountId, id))
          .orderBy(desc(rankHistory.recordedAt), desc(rankHistory.id))

        return rows.map((row) => ({
          ...row,
          recordedAt: row.recordedAt.getTime(),
        }))
      },
      { auth: true, params: t.Object({ id: t.String() }) },
    )
    .post(
      '/',
      async ({ body, me, set, status, request }) => {
        const { values, problems } = normalizeRiotAccountId(body)
        if (problems.length > 0) {
          return status(422, {
            message: 'Invalid Riot ID',
            details: problems.map((problem) => ({
              path: problem.field,
              message: problem.message,
            })),
          })
        }

        const platform = body.platform ?? DEFAULT_RIOT_PLATFORM
        if (!isPlatform(platform)) {
          return status(422, {
            message: 'Invalid platform',
            details: [{ path: 'platform', message: 'Unknown platform' }],
          })
        }

        // our own budget guard runs before Riot: a denied save costs zero requests
        const decision = throttle.take(me.id)
        if (!decision.allowed) {
          set.headers['retry-after'] = String(decision.retryAfterSeconds)
          return status(429, {
            message: TOO_MANY,
            retryAfterSeconds: decision.retryAfterSeconds,
          })
        }

        // The server re-resolves; a client-supplied `puuid` or rank is never read. A failed
        // lookup is a refused save: `puuid` is required, so there is no unverified row to write.
        const result = await riot.lookupAccount({ ...values, platform })
        if (!result.ok) {
          if (result.error.kind === 'rate_limited' && result.error.retryAfterSeconds !== null) {
            set.headers['retry-after'] = String(result.error.retryAfterSeconds)
          }

          const sentence = SENTENCES[result.error.kind]
          return status(sentence.status, { message: sentence.message })
        }

        // Riot's canonical label wins, so a rename lands on the next save (§2)
        const label = { gameName: result.account.gameName, tagLine: result.account.tagLine }
        const now = new Date()
        const snapshot = snapshotFields(result, now)

        let row: typeof riotAccounts.$inferSelect | undefined
        try {
          row = await db.transaction(async (tx) => {
            await lockPlayer(tx, me.id)
            const [existing] = await tx
              .select({ value: count() })
              .from(riotAccounts)
              // live accounts only: archiving your only account must leave the next add as main
              .where(and(eq(riotAccounts.userId, me.id), isNull(riotAccounts.archivedAt)))

            const [inserted] = await tx
              .insert(riotAccounts)
              .values({
                id: crypto.randomUUID(),
                // never from the body: an account can only ever belong to its caller
                userId: me.id,
                ...label,
                platform,
                ...snapshot,
                // the first account is the main one; switching is its own endpoint
                isMain: (existing?.value ?? 0) === 0,
                createdAt: now,
              })
              .returning()

            return inserted
          })
        } catch (error) {
          // the DB rule, turned into a sentence instead of a 500
          if (uniqueViolation(error) === RIOT_ID_INDEX) return status(409, RIOT_ID_TAKEN)
          throw error
        }

        if (!row) return status(500, { message: 'Could not add account' })

        const log = requestLogger?.(request) ?? noopLogger
        log.info('riot_account.created', {
          userId: me.id,
          accountId: row.id,
          isMain: row.isMain,
          platform,
          // what the lookup bought, not what the player typed
          verified: snapshot.verifiedAt !== null,
          partial: result.partial,
        })

        await publishRoster(me.id)
        return toRiotAccountDto(row, null)
      },
      { auth: true, body: accountBody },
    )
    .put(
      '/:id/main',
      async ({ params: { id }, me, status, request }) => {
        let changedMain = false
        const result = await db.transaction(async (tx) => {
          await lockPlayer(tx, me.id)

          const [target] = await tx
            .select()
            .from(riotAccounts)
            // the userId predicate is what makes another player's id a 404; an archived row is 404
            // too, because "main" is a property of the accounts somebody still uses
            .where(
              and(
                eq(riotAccounts.id, id),
                eq(riotAccounts.userId, me.id),
                isNull(riotAccounts.archivedAt),
              ),
            )
            .limit(1)

          if (!target) return undefined
          // already main: nothing to write, and the caller still gets the account back
          if (target.isMain) return target

          // Down before up. A single `set isMain = (id = target)` can trip the partial unique
          // index on row order; two statements inside one transaction cannot leave the player
          // with two mains or, once committed, with none.
          await tx
            .update(riotAccounts)
            .set({ isMain: false })
            .where(and(eq(riotAccounts.userId, me.id), eq(riotAccounts.isMain, true)))

          const [updated] = await tx
            .update(riotAccounts)
            .set({ isMain: true })
            .where(eq(riotAccounts.id, target.id))
            .returning()

          changedMain = true
          return updated
        })

        if (!result) return status(404, NOT_FOUND)

        const log = requestLogger?.(request) ?? noopLogger
        log.info('riot_account.main_changed', {
          userId: me.id,
          accountId: result.id,
        })

        if (changedMain) await publishRoster(me.id)
        return toRiotAccountDto(result, null)
      },
      { auth: true, params: t.Object({ id: t.String() }) },
    )
    .delete(
      '/:id',
      async ({ params: { id }, me, status, request }) => {
        /**
         * Archiving, not deleting (match-history.md §5.6). The row is what turns a stored puuid into
         * a person, so a delete would leave every game that account played attributed to nobody —
         * and with the puuid as the only path back, that is unrecoverable.
         *
         * Read first, then write: the response needs `wasMain` from the *before* state, and one
         * statement cannot both clear the flag and report it.
         */
        const archived = await db.transaction(async (tx) => {
          await lockPlayer(tx, me.id)

          const [row] = await tx
            .select()
            .from(riotAccounts)
            .where(
              and(
                eq(riotAccounts.id, id),
                eq(riotAccounts.userId, me.id),
                // already archived → 404, so a double click is not a second event
                isNull(riotAccounts.archivedAt),
              ),
            )
            .limit(1)

          if (!row) return undefined

          await tx
            .update(riotAccounts)
            // `isMain: false` in the same statement frees the partial unique index before the
            // promotion below, so the player never has two mains and never has none
            .set({ archivedAt: new Date(), isMain: false })
            .where(eq(riotAccounts.id, row.id))

          // archiving the main must not leave accounts without one: promote the oldest live one
          if (row.isMain) {
            const [next] = await tx
              .select({ id: riotAccounts.id })
              .from(riotAccounts)
              .where(and(eq(riotAccounts.userId, me.id), isNull(riotAccounts.archivedAt)))
              .orderBy(asc(riotAccounts.createdAt), asc(riotAccounts.id))
              .limit(1)

            if (next) {
              await tx
                .update(riotAccounts)
                .set({ isMain: true })
                .where(eq(riotAccounts.id, next.id))
            }
          }

          return row
        })

        if (!archived) return status(404, NOT_FOUND)

        const log = requestLogger?.(request) ?? noopLogger
        // `archived`, not `deleted`: the row is still there, and a log line that says otherwise
        // sends the next reader looking for a row that never left
        log.info('riot_account.archived', {
          userId: me.id,
          accountId: archived.id,
          wasMain: archived.isMain,
        })

        await publishRoster(me.id)
        return { ok: true }
      },
      { auth: true, params: t.Object({ id: t.String() }) },
    )
}

export type RiotAccountRoutes = ReturnType<typeof createRiotAccountRoutes>
