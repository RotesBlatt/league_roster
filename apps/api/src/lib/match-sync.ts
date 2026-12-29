import type { Platform } from '@lol/shared'
import { eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { accountSyncs, riotAccounts } from '../db/schema.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import { recordSkippedMatches, wasSkipped } from './match-skip.ts'
import { isStalePuuid } from './match-sync-state.ts'
import { isIntegrityViolation } from './pg-errors.ts'
import { hasRiotMatch, storeRiotMatch } from './riot-match-write.ts'

/**
 * One account's window, walked (match-history.md §4.3, §4.4).
 *
 * The shape of the walk is the budget, so it is worth stating plainly:
 *
 * ```text
 * for each page of ids, newest first:
 *     for each id:
 *         if we already store it  → skip, spend nothing          (§4.4)
 *         if Riot already refused it → skip, spend nothing       (§4.3)
 *         else fetch the detail, store it                        (one request)
 *     stop if this page held a known id                          (ids are newest first)
 *     stop if the page was short                                 (the window is exhausted)
 *     stop after `maxPages`                                      (one account cannot starve the rest)
 * ```
 *
 * **The probe before the fetch is the point.** A Flex game all five of our players were in appears
 * in five lists; the first walk stores it and the next four walks ask the database instead of Riot.
 * `ON CONFLICT DO NOTHING` in the writer keeps that *safe*; this keeps it *cheap* (§4.2).
 *
 * **Every request goes through the bucket.** Not a `sleep` between calls: the bucket is one shared
 * budget for the whole process, so ten accounts walked one after another cannot burst past the
 * key's allowance together (§4.2).
 *
 * **Failures are values, never exceptions.** A 429 mid-walk returns what was stored so far plus the
 * error, so the caller can stop the cycle and record `lastError` without losing the cursor or the
 * games already fetched. A 404 is different: Riot has gaps and prunes old games, so it is written to
 * `match_skip` — inside this module, because "never ask twice" must hold for every caller — and the
 * walk carries on (§4.3).
 */

/**
 * Riot's maximum page size. A full page means "there may be more", which is the only reason the
 * walk asks again at all.
 */
const DEFAULT_PAGE_SIZE = 100

/** Per account, per tick: one pathological account must not spend the whole cycle's budget (§4.3). */
const DEFAULT_MAX_PAGES = 5

/**
 * The `startTime` pre-filter reaches an hour before the cursor, because Riot's timestamps and ours
 * differ by seconds. It is a cheap filter, never the terminator — the known-id check is that (§4.3).
 */
const DEFAULT_MARGIN_MS = 3_600_000

export type SyncAccountInput = {
  db: Db
  riot: RiotClient
  bucket: TokenBucket
  account: { riotAccountId: string; puuid: string; platform: Platform }
  /**
   * The account's cursor: only games from here on. `null` on a first sync, which means "from now
   * on" — never "from the epoch", because that would ask for a player's whole history (§4.5).
   */
  since: Date | null
  /** Injected so `fetchedAt` is assertable. */
  now?: Date
  /**
   * Stop once this many **kept** games (`known + created`) have been seen — not this many ids.
   *
   * Set only by the backfill (§4.5): "the last 20" means twenty stored Rift games, and Riot's id
   * list cannot say what map a game was on. In goal mode a known id is progress rather than a
   * terminator, so the walk pages past games we already hold and past the ones we discard (§6).
   *
   * Unset for the periodic sync, where the cursor is the terminator and "enough" is meaningless.
   */
  goal?: number
  pageSize?: number
  maxPages?: number
  marginMs?: number
  /** Injected so a test never waits on the bucket. */
  sleep?: (ms: number) => Promise<void>
}

export type SyncAccountResult = {
  /** Detail calls made — the number the budget is measured in (§4.2). */
  fetched: number
  /** Rows actually inserted. Less than `fetched` only when another walk raced us to a game. */
  created: number
  /** Riot queue ids of the games inserted by this walk, for the immediate snapshot refresh. */
  createdQueues: number[]
  /** Riot ids of the games inserted by this walk, for the team event hints. */
  createdMatchIds: string[]
  /** Ids we already held, each one a request that was never spent (§4.4). */
  known: number
  /** Ids on the skip list — games Riot listed once and never served again (§4.3). */
  skipped: number
  /**
   * Games fetched and deliberately not kept, because they are not Summoner's Rift (§6). Each one is
   * written to the skip list, so this counts the *first* meeting, not every walk.
   */
  ignored: number
  /**
   * Requests actually spent: one per list page plus one per detail call (§4.2). The number a cycle
   * logs, and the only honest way to say what the budget cost — `accounts + fetched` is a lower
   * bound, because a paginated account spends more than one list call.
   */
  requests: number
  /** 404s — the caller records these and never asks again; the retry would be the bug (§4.3). */
  missing: string[]
  /**
   * Games Riot sent that our schema could not hold (a constraint we did not predict). Recorded as
   * skips, because one such payload must never be able to end the process (B4).
   */
  unstoreable: number
  /** True when the walk stopped before the window was exhausted. */
  partial: boolean
  /** Set when Riot refused mid-walk: the caller should stop the cycle (§4.2). */
  error: RiotError | null
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Waits for a token, then runs the call. The loop is the limiter: `take()` answers how long until
 * the next token and never 0, so this cannot spin.
 */
export async function budgeted<T>(
  bucket: TokenBucket,
  sleep: ((ms: number) => Promise<void>) | undefined,
  run: () => Promise<T>,
): Promise<T> {
  for (;;) {
    const decision = bucket.take()
    if (decision.allowed) return run()
    // a caller that did not inject a sleep still waits: the budget is not optional, only its clock
    await (sleep ?? defaultSleep)(decision.waitMs)
  }
}

export async function syncAccount({
  db,
  riot,
  bucket,
  account,
  since,
  now = new Date(),
  pageSize = DEFAULT_PAGE_SIZE,
  maxPages = DEFAULT_MAX_PAGES,
  marginMs = DEFAULT_MARGIN_MS,
  goal,
  sleep = defaultSleep,
}: SyncAccountInput): Promise<SyncAccountResult> {
  const result: SyncAccountResult = {
    fetched: 0,
    created: 0,
    createdQueues: [],
    createdMatchIds: [],
    known: 0,
    skipped: 0,
    ignored: 0,
    requests: 0,
    missing: [],
    unstoreable: 0,
    partial: false,
    error: null,
  }

  const startTime = since === null ? undefined : new Date(since.getTime() - marginMs)

  /** Rift games accounted for: what "the last 20" actually counts (§4.5). */
  const kept = () => result.known + result.created
  const reachedGoal = () => goal !== undefined && kept() >= goal

  let puuid = account.puuid

  /**
   * One list page. A function because the page is asked **twice** in the stale-puuid case: once with
   * the puuid the row held, once with the one Riot resolved for the same label.
   */
  const listPage = (page: number) =>
    budgeted(bucket, sleep, () =>
      riot.getMatchIds({
        puuid,
        platform: account.platform,
        // no `queue` filter: Riot is known to return nothing for a queue the game exists in, so we
        // classify locally instead of trusting the filter (§4.3)
        count: pageSize,
        start: page * pageSize,
        startTime,
      }),
    )

  // Once per walk, not once per page: a heal that does not fix the puuid must not become a loop.
  let askedRiotToReResolve = false

  for (let page = 0; page < maxPages; page += 1) {
    result.requests += 1
    let listed = await listPage(page)

    /**
     * **A `bad_request` here is a stale identity, not a dead account** (B3). Riot's "Exception
     * decrypting <puuid>" means the puuid we hold belongs to no shard it can read, while the label
     * in the row still resolves — to a different puuid. Try that once, write it back, and ask again;
     * everything downstream (the probes, the skip list, the budget) is unchanged.
     */
    if (!listed.ok && !askedRiotToReResolve && isStalePuuid(listed.error)) {
      askedRiotToReResolve = true
      // the lookup costs a request, and an honest budget counts it
      result.requests += 1
      const healed = await reResolveStalePuuid({
        db,
        riot,
        bucket,
        sleep,
        now,
        riotAccountId: account.riotAccountId,
      })

      if (healed !== null) {
        puuid = healed
        result.requests += 1
        listed = await listPage(page)
      }
    }

    if (!listed.ok) {
      // the cursor is untouched: the next tick asks again from the same place
      result.error = listed.error
      result.partial = true
      return result
    }

    const ids = listed.matchIds
    if (ids.length === 0) return result

    let pageHeldAKnownId = false

    for (const matchId of ids) {
      // the cheap half of the design: a game we hold costs an index lookup, not a request
      if (await hasRiotMatch(db, matchId)) {
        result.known += 1
        pageHeldAKnownId = true
        // in goal mode a game we already hold still counts toward the twenty (§4.5)
        if (reachedGoal()) return result
        continue
      }

      // …and so does one Riot already refused: asking again every hour is the bug (§4.3). This is
      // deliberately *not* a reason to stop paging — a skip is one gap, and unlike a known id in a
      // newest-first list it says nothing about the ids behind it.
      if (await wasSkipped(db, matchId)) {
        result.skipped += 1
        continue
      }

      result.requests += 1
      const detail = await budgeted(bucket, sleep, () =>
        riot.getMatch({ matchId, platform: account.platform }),
      )

      if (!detail.ok) {
        if (detail.error.kind !== 'not_found') {
          result.error = detail.error
          result.partial = true
          return result
        }

        // Riot lists a game it will not serve. Written down here, because "never ask twice" has to
        // hold for every caller of this function — not for the one loop that remembered to do it.
        result.missing.push(matchId)
        await recordSkippedMatches(db, { ids: [matchId], reason: detail.error.kind, now })
        continue
      }

      result.fetched += 1

      let stored: Awaited<ReturnType<typeof storeRiotMatch>>
      try {
        stored = await storeRiotMatch(db, detail.match, { now, raw: detail.raw })
      } catch (error) {
        /**
         * **A payload that does not fit our schema is that game's problem, not the process's** (B4).
         *
         * Uncaught, this reached `unhandledRejection` → `process.exit(1)`, and because the game was
         * never recorded the next cycle fetched it again: an outage that repeats every minute.
         *
         * Only **integrity** failures are swallowed. A lost connection or a cancelled query is ours,
         * and skipping on those would silently discard every game until somebody noticed — so it is
         * rethrown into the per-account error handling that already exists.
         */
        if (!isIntegrityViolation(error)) throw error

        result.unstoreable += 1
        await recordSkippedMatches(db, { ids: [matchId], reason: 'unstoreable', now })
        continue
      }

      // a game we chose not to keep (not the Rift, §6) is still a game we must not keep asking
      // about: recorded exactly like a 404, so the next walk spends no detail call on it (§4.3)
      if (stored.ignored !== null) {
        result.ignored += 1
        await recordSkippedMatches(db, { ids: [matchId], reason: stored.ignored, now })
        continue
      }

      if (stored.created) {
        result.created += 1
        result.createdQueues.push(detail.match.queueId)
        result.createdMatchIds.push(matchId)
      }
      if (reachedGoal()) return result
    }

    // ids are newest first, so a known id means everything behind it is older than our cursor —
    // except in goal mode, where what we hold is exactly the progress we are counting (§4.5)
    if (pageHeldAKnownId && goal === undefined) return result
    // a short page is Riot saying "that was all of it"
    if (ids.length < pageSize) return result
  }

  // we ran out of pages before we ran out of window
  result.partial = true
  return result
}

/**
 * Ask the account endpoint what the current puuid is for the label we stored (B3).
 *
 * The row keeps `gameName#tagLine` — the thing a human would re-add — so a puuid Riot refuses to
 * decrypt can be repaired without asking anybody: a shard transfer or a re-registration mints a new
 * puuid for the same Riot ID. Returns `null` when the label no longer resolves, or resolves to the
 * puuid we already hold; in both cases the walk's original `bad_request` is the honest answer.
 */
async function reResolveStalePuuid({
  db,
  riot,
  bucket,
  sleep,
  now,
  riotAccountId,
}: {
  db: Db
  riot: RiotClient
  bucket: TokenBucket
  sleep: (ms: number) => Promise<void>
  now: Date
  riotAccountId: string
}): Promise<string | null> {
  const [row] = await db
    .select({
      puuid: riotAccounts.puuid,
      gameName: riotAccounts.gameName,
      tagLine: riotAccounts.tagLine,
      platform: riotAccounts.platform,
    })
    .from(riotAccounts)
    .where(eq(riotAccounts.id, riotAccountId))

  if (!row) return null

  const lookup = await budgeted(bucket, sleep, () =>
    riot.lookupAccount({
      gameName: row.gameName,
      tagLine: row.tagLine,
      platform: row.platform as Platform,
    }),
  )

  if (!lookup.ok || lookup.account.puuid === row.puuid) return null

  await db
    .update(riotAccounts)
    .set({
      puuid: lookup.account.puuid,
      // Riot's canonical label is the current name — show that, not what was typed in (§B3)
      gameName: lookup.account.gameName,
      tagLine: lookup.account.tagLine,
      // and say it happened: a silent repair is the half of B3 that hurt
      reResolvedAt: now,
    })
    .where(eq(riotAccounts.id, riotAccountId))

  // the account is readable again, so the state that says otherwise must go with it — otherwise
  // the profile keeps offering "re-add it" for an account a backfill just synced
  await db
    .update(accountSyncs)
    .set({ lastError: null, consecutiveFailures: 0 })
    .where(eq(accountSyncs.riotAccountId, riotAccountId))

  return lookup.account.puuid
}
