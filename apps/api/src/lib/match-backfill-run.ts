import { RIOT_MATCH_ID_PAGE_MAX } from '@lol/shared'
import type { createDb, Db } from '../db/index.ts'
import type { Bus } from '../realtime/bus.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import {
  loadBackfill,
  pendingBackfillAccounts,
  recordBackfillAccount,
  teamsWithRunningBackfill,
} from './match-backfill-store.ts'
import { syncAccount } from './match-sync.ts'
import { isAccountFailure } from './match-sync-state.ts'
import { withMatchSyncLock } from './match-sync-tick.ts'

/**
 * Walks a queued backfill (match-history.md §4.5).
 *
 * **It is not a second walk.** Each account is `syncAccount({ since: null, pageSize: games,
 * maxPages: 1 })` — the same function the hourly loop calls, so the dedup probe (§4.4), the skip
 * list (§4.3), the shared token bucket (§4.2) and "stop on a known id" all apply without a line of
 * new logic. That is what makes a team's 20-per-account request cost one detail call per *game*
 * rather than one per account.
 *
 * **The chunk boundary is one account, by default**, and that is deliberate rather than timid: the
 * resumable state we store is `match_backfill_account.doneAt`, so an account is the largest unit a
 * crash can lose. A 100-game account is ~101 requests, which is longer than the ~10 s the doc
 * pictures for a chunk — the honest fix for that is an offset inside the account, not a smaller
 * chunk, and it is not needed until someone asks for 100.
 *
 * **It takes the cycle's own advisory lock**, never a second one: these are the same budget and the
 * same tables as the hourly loop, so the two must never walk at once. A tick that finds the lock
 * taken answers `{ ran: false }`, which it already treats as normal (§4.1) — so a backfill neither
 * starves the loop nor is starved by it.
 *
 * **Failures are values.** A 429 or an outage stops the chunk and is recorded on the account that
 * met it; the run stays `running` and the next call resumes. The captain's `POST` returned long ago,
 * so there is nobody to throw at.
 */

type Client = ReturnType<typeof createDb>['client']

export type RunBackfillInput = {
  db: Db
  /** The postgres-js handle — the lock needs a connection it can hold for the whole chunk. */
  client: Client
  riot: RiotClient
  bucket: TokenBucket
  teamId: string
  now?: Date
  /** Accounts walked per chunk. One is the unit of resumability, so one is the default. */
  chunkAccounts?: number
  /**
   * How many chunks one call may spend before it hands back control (§4.5). Ten accounts are ten
   * chunks, so the default drains an ordinary roster in one call while still ending.
   */
  maxChunks?: number
  /** Injected so a test never waits on the bucket. */
  sleep?: (ms: number) => Promise<void>
  /** publishes `match:games` for the team whenever a chunk changes games or progress */
  bus: Bus
}

export type RunBackfillResult =
  /** The cycle lock is held on the first attempt: somebody else is walking. Not a wait. */
  | { ran: false }
  | {
      ran: true
      /** Accounts finished by this call. Lower than the roster: that is what resumable means. */
      accounts: number
      /** Requests spent here — list pages plus detail calls (§4.2). */
      requests: number
      /** Rows inserted; the same number whether one account or five listed the game. */
      created: number
      /** True only when every account of the request is finished. */
      complete: boolean
    }

/**
 * Whether a failed walk should keep the account queued (§4.5).
 *
 * The hourly loop can leave an account queued for weeks, because its retry is free when the account
 * is not due (`isDue`). A backfill has no such filter, so a permanently broken account would be
 * asked again **every minute, forever** — spending a request each time and keeping the run
 * `running`, which keeps the page polling and the captain's buttons hidden.
 *
 * So the distinction is the one `account_sync` already makes, reused rather than restated: a puuid
 * Riot will not list or cannot decrypt is about **that account** — `bad_request` is the real case
 * (`400 Bad Request - Exception decrypting <puuid>`, observed 2026-11-29) — and is never retried;
 * a rate limit, a dead key or an outage is about **us**, and next minute may be fine.
 */
export function backfillRetryable(error: RiotError): boolean {
  return !isAccountFailure(error)
}

/**
 * Drains as much of the run as `maxChunks` allows, **releasing the lock between chunks**.
 *
 * That sentence is the whole shape: holding the lock for a four-minute backfill would make the
 * hourly tick answer `{ ran: false }` for four minutes, and a backfill that skips a tick to catch up
 * on history is the wrong trade. Releasing lets the tick interleave, and re-acquiring means two
 * backfills — or a backfill and a tick — still never walk at the same moment (§4.5).
 */
export async function runBackfill(input: RunBackfillInput): Promise<RunBackfillResult> {
  const { client, db, teamId, chunkAccounts = 1, maxChunks = 10, bus, ...rest } = input

  let accounts = 0
  let requests = 0
  let created = 0

  for (let index = 0; index < maxChunks; index += 1) {
    const outcome = await withMatchSyncLock(client, () =>
      chunk({ db, teamId, chunkAccounts, ...rest }),
    )

    // The first refusal means somebody else is walking; the run is simply not ours this time.
    // A later one means we lost the lock to a tick between chunks — stop, the next call resumes.
    if (outcome === null) {
      if (index === 0) return { ran: false }
      break
    }

    accounts += outcome.accounts
    requests += outcome.requests
    created += outcome.created

    // progress changed when an account finished, even if the walk found no new game
    if (outcome.accounts > 0 || outcome.created > 0) {
      bus.publish({ teamId, kind: 'match:games' })
    }

    if (outcome.complete) {
      return { ran: true, accounts, requests, created, complete: true }
    }

    // A chunk that finished fewer accounts than its budget is one that stopped for a reason: a 429,
    // an outage, or nothing left to walk. Either way this call is done; the run stays resumable.
    if (outcome.accounts < chunkAccounts) break
  }

  return { ran: true, accounts, requests, created, complete: false }
}

type ChunkInput = Omit<RunBackfillInput, 'client' | 'maxChunks' | 'bus'>

export type DrainBackfillsInput = Omit<RunBackfillInput, 'teamId'> & {
  /** Teams served per drain. Three keeps one cycle from becoming a backfill job (§4.2). */
  limit?: number
}

export type DrainBackfillsResult = {
  /** Teams the drain attempted — not every team that has ever asked. */
  teams: number
  /** Teams whose run finished during this drain. */
  complete: number
  accounts: number
  requests: number
}

/**
 * Serves the teams whose backfill is still owed a walk (§4.5), one after another.
 *
 * **A failure is that team's, not the drain's** — the same rule the hourly loop applies to a broken
 * account (§4.2). A dead key or a busy budget leaves the run `running` and the next drain resumes;
 * it must never stop another team from being served.
 *
 * `limit` is small on purpose: this runs beside the hourly cycle, and a drain that served every
 * waiting team would be the "one impatient click parks the API budget for twenty minutes" failure
 * the refresh button was designed to avoid (§4.6).
 */
export async function drainBackfills({
  db,
  limit = 3,
  ...rest
}: DrainBackfillsInput): Promise<DrainBackfillsResult> {
  const teamIds = await teamsWithRunningBackfill(db, limit)

  let complete = 0
  let accounts = 0
  let requests = 0

  for (const teamId of teamIds) {
    const result = await runBackfill({ db, teamId, ...rest })

    // the lock went to a tick (or another instance): the rest of this drain would too
    if (!result.ran) break

    accounts += result.accounts
    requests += result.requests
    if (result.complete) complete += 1
  }

  return { teams: teamIds.length, complete, accounts, requests }
}

async function chunk({
  db,
  riot,
  bucket,
  teamId,
  now = new Date(),
  chunkAccounts = 1,
  sleep,
}: ChunkInput): Promise<Extract<RunBackfillResult, { ran: true }>> {
  const state = await loadBackfill(db, teamId)

  // Nothing queued, or nothing left: `accounts: 0` and an honest `complete`. Reading the run through
  // the same function the page reads is what keeps "done" meaning one thing (§4.5).
  if (state?.progress.status !== 'running') {
    return { ran: true, accounts: 0, requests: 0, created: 0, complete: true }
  }

  const accounts = await pendingBackfillAccounts(db, teamId, chunkAccounts)

  let finished = 0
  let requests = 0
  let created = 0

  for (const account of accounts) {
    const walk = await syncAccount({
      db,
      riot,
      bucket,
      account: {
        riotAccountId: account.riotAccountId,
        puuid: account.puuid,
        platform: account.platform,
      },
      // `null`, never a date: a backfill asks for history, not for a window (§4.5)
      since: null,
      // Riot's whole page, so finding twenty Rift games among many ARAM ones costs detail calls
      // rather than extra list pages — the goal is what stops us, not the page size
      pageSize: RIOT_MATCH_ID_PAGE_MAX,
      /**
       * **Twenty means twenty stored Rift games** (§4.5), not twenty ids of which two may be Arena.
       * Bounded by `maxPages` so a history that is almost entirely ARAM cannot walk for ever:
       * 5 × 100 ids of pure ARAM is 500 detail calls, and no more.
       */
      goal: state.games,
      maxPages: 5,
      now,
      sleep,
    })

    requests += walk.requests
    created += walk.created

    await recordBackfillAccount(db, {
      teamId,
      riotAccountId: account.riotAccountId,
      requests: walk.requests,
      created: walk.created,
      // a 429 is about the key, not the account, so the account is not blamed — it just stays
      // pending, and `lastError` says the walk met something
      error: walk.error?.kind ?? null,
      // a refusal that belongs to the account ends its walk for good (see `backfillRetryable`);
      // anything else is about us and leaves it queued for the next chunk
      finished: walk.error === null || !backfillRetryable(walk.error),
      now,
    })

    // a rate limit or an outage: stop the chunk, the next one resumes where this one stopped
    if (walk.error !== null && backfillRetryable(walk.error)) {
      return { ran: true, accounts: finished, requests, created, complete: false }
    }

    finished += 1
  }

  const after = await loadBackfill(db, teamId)
  return {
    ran: true,
    accounts: finished,
    requests,
    created,
    complete: after?.progress.status === 'done',
  }
}
