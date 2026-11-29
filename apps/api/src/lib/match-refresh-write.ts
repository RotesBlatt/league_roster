import { manualRefreshState, type Platform } from '@lol/shared'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { createDb, Db } from '../db/index.ts'
import { accountSyncs, matchRefreshes, memberships, riotAccounts } from '../db/schema.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'
import { syncAccount } from './match-sync.ts'
import { firstSyncFloor, isAccountFailure } from './match-sync-state.ts'
import { withMatchSyncLock } from './match-sync-tick.ts'

/**
 * **Jetzt aktualisieren** (match-history.md §4.6) — the same sync, now, for one team.
 *
 * It is not a second code path: the walk is `syncAccount`, the budget is the shared token bucket, and
 * the lock is the one the hourly cycle holds. What this module adds is the two rules that make a
 * button safe:
 *
 * - **a cooldown per team**, enforced *before* any Riot call and spent **on attempt** — a cycle that
 *   died on a 429 must still count, or the retry storm is free;
 * - **"running" is an answer, not a wait**: if a cycle already holds the lock, the click returns
 *   `{ ok: false, reason: 'running' }` instead of queueing behind it or starting a second one.
 *
 * It never triggers history loading (§4.5): the button means "catch me up on the last hour", not
 * "download six months".
 */

type Client = ReturnType<typeof createDb>['client']

export type TeamRefreshResult =
  | { ok: true; syncedAt: Date; newMatches: number; partial: boolean }
  | { ok: false; reason: 'cooldown'; retryAfterSeconds: number }
  | { ok: false; reason: 'running' }

export type RunTeamRefreshInput = {
  db: Db
  client: Client
  riot: RiotClient
  bucket: TokenBucket
  teamId: string
  /** Who pressed it; stored so a shared, rate-limited action is attributable. */
  userId: string
  now?: Date
  /** Bounded on purpose: an HTTP request must not park the shared budget for a minute. */
  limit?: number
  maxPages?: number
}

const DEFAULT_ACCOUNT_LIMIT = 20
const DEFAULT_MAX_PAGES = 1

export async function runTeamRefresh({
  db,
  client,
  riot,
  bucket,
  teamId,
  userId,
  now = new Date(),
  limit = DEFAULT_ACCOUNT_LIMIT,
  maxPages = DEFAULT_MAX_PAGES,
}: RunTeamRefreshInput): Promise<TeamRefreshResult> {
  const [state] = await db
    .select({ lastAttemptAt: matchRefreshes.lastManualRefreshAt })
    .from(matchRefreshes)
    .where(eq(matchRefreshes.teamId, teamId))
    .limit(1)

  const decision = manualRefreshState(state?.lastAttemptAt ?? null, now)
  // before any request: a refused click costs the shared budget nothing
  if (!decision.allowed) {
    return { ok: false, reason: 'cooldown', retryAfterSeconds: decision.retryAfterSeconds }
  }

  const accounts = await teamAccounts(db, teamId)

  const summary = await withMatchSyncLock(client, async () => {
    // the cooldown is spent here — on attempt, inside the lock, before any Riot call
    await recordAttempt(db, { teamId, userId, now, outcome: 'running' })

    let created = 0
    let partial = false
    let outcome = 'ok'

    for (const account of accounts.slice(0, limit)) {
      const walked = await syncAccount({
        db,
        riot,
        bucket,
        account,
        since: account.since,
        now,
        maxPages,
      })

      created += walked.created
      if (walked.error === null) continue

      outcome = walked.error.kind
      partial = true
      // a rate limit or a dead key stops the click: continuing would spend what is left (§4.2)
      if (!isAccountFailure(walked.error)) break
    }

    await recordAttempt(db, { teamId, userId, now, outcome })
    return { created, partial }
  })

  // somebody else is cycling: honest, and it did not spend the cooldown
  if (summary === null) return { ok: false, reason: 'running' }

  return {
    ok: true,
    syncedAt: now,
    newMatches: summary.created,
    partial: summary.partial,
  }
}

/**
 * This team's accounts, with their cursors: active members only, archived accounts excluded — the
 * same gates the hourly loop applies, for the same reasons. Deliberately **not** filtered by
 * `isDue`: the button means "now, regardless of the timer", which is the whole point of it.
 */
async function teamAccounts(db: Db, teamId: string) {
  const rows = await db
    .select({
      riotAccountId: riotAccounts.id,
      puuid: riotAccounts.puuid,
      platform: riotAccounts.platform,
      createdAt: riotAccounts.createdAt,
      since: accountSyncs.newestMatchStartAt,
    })
    .from(memberships)
    .innerJoin(riotAccounts, eq(riotAccounts.userId, memberships.userId))
    .leftJoin(accountSyncs, eq(accountSyncs.riotAccountId, riotAccounts.id))
    .where(
      and(
        eq(memberships.teamId, teamId),
        eq(memberships.status, 'active'),
        isNull(riotAccounts.archivedAt),
      ),
    )
    .orderBy(asc(riotAccounts.createdAt))

  return rows.map((row) => ({
    riotAccountId: row.riotAccountId,
    puuid: row.puuid,
    platform: row.platform as Platform,
    // the same rule the hourly loop uses: a first sync starts at the account's creation, never at
    // Riot's newest page — otherwise "refresh" imports a year of history (§4.5)
    since: firstSyncFloor(row.since, row.createdAt),
  }))
}

/** One row per team; `lastAttemptAt` is what the cooldown reads, so it is written first. */
async function recordAttempt(
  db: Db,
  { teamId, userId, now, outcome }: { teamId: string; userId: string; now: Date; outcome: string },
): Promise<void> {
  await db
    .insert(matchRefreshes)
    .values({ teamId, lastManualRefreshAt: now, lastManualRefreshBy: userId, lastOutcome: outcome })
    .onConflictDoUpdate({
      target: matchRefreshes.teamId,
      set: { lastManualRefreshAt: now, lastManualRefreshBy: userId, lastOutcome: outcome },
    })
}

/** What the button shows on load (§9) — the server's view, not the UI's guess. */
export type RefreshStateDto = {
  refreshable: boolean
  /** ISO string, like every other DTO timestamp — a `Date` here is a type that lies over JSON. */
  lastRefreshAt: string | null
  lastOutcome: string | null
  /** Only present when refused; the same number the `429` would carry. */
  retryAfterSeconds?: number
}

/**
 * The cooldown as the client needs it: enough to render "Stand: vor 12 Minuten" and a countdown
 * that agrees with the server.
 *
 * Read separately from the click so a page reload keeps counting down. A UI that derives the
 * countdown from its own click timestamp resets on every refresh of the page, and then the button
 * looks pressable while the server answers `429` — which reads as a bug, not as a rule.
 */
export async function refreshStateFor(
  db: Db,
  teamId: string,
  now = new Date(),
): Promise<RefreshStateDto> {
  const [row] = await db
    .select({
      lastRefreshAt: matchRefreshes.lastManualRefreshAt,
      lastOutcome: matchRefreshes.lastOutcome,
    })
    .from(matchRefreshes)
    .where(eq(matchRefreshes.teamId, teamId))
    .limit(1)

  const decision = manualRefreshState(row?.lastRefreshAt ?? null, now)
  const state = {
    refreshable: decision.allowed,
    // the column is NOT NULL, so `undefined` (never refreshed) is the only empty case
    lastRefreshAt: row === undefined ? null : row.lastRefreshAt.toISOString(),
    lastOutcome: row?.lastOutcome ?? null,
  }

  // one shape, and `retryAfterSeconds` only when it means something
  return decision.allowed ? state : { ...state, retryAfterSeconds: decision.retryAfterSeconds }
}
