import { isRefreshDue, type Platform } from '@lol/shared'
import { desc, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { rankHistory, riotAccounts } from '../db/schema.ts'
import type { TokenBucket } from '../riot/bucket.ts'
import type { RiotClient } from '../riot/client.ts'
import type { RiotError } from '../riot/mappers.ts'
import { decideRefresh } from './account-refresh.ts'
import type { Logger } from './log/logger.ts'
import { noopLogger } from './log/noop.ts'
import { budgeted } from './match-sync.ts'
import { decideRankHistoryChanges, type RankHistoryLatest } from './rank-history.ts'

export type RefreshAccountRow = {
  riotAccountId: string
  puuid: string
  platform: Platform
  gameName?: string
  tagLine?: string
}

export type RefreshAccountResult = { ok: true } | { ok: false; error: RiotError }

/** Live accounts whose snapshot is due for the daily fallback (account-refresh.md §2). */
export async function dueRefreshAccounts(db: Db, now: Date): Promise<RefreshAccountRow[]> {
  const rows = await db
    .select({
      riotAccountId: riotAccounts.id,
      puuid: riotAccounts.puuid,
      platform: riotAccounts.platform,
      gameName: riotAccounts.gameName,
      tagLine: riotAccounts.tagLine,
      fetchedAt: riotAccounts.fetchedAt,
    })
    .from(riotAccounts)
    .where(isNull(riotAccounts.archivedAt))

  return rows
    .filter((row) => isRefreshDue(row.fetchedAt, now))
    .map((row) => ({
      riotAccountId: row.riotAccountId,
      puuid: row.puuid,
      platform: row.platform as Platform,
      gameName: row.gameName,
      tagLine: row.tagLine,
    }))
}

export async function refreshAccountSnapshot({
  db,
  riot,
  bucket,
  logger = noopLogger,
  account,
  includeLabel,
  trigger,
  now,
  sleep,
}: {
  db: Db
  riot: RiotClient
  bucket: TokenBucket
  logger?: Logger
  account: RefreshAccountRow
  /** The daily fallback also checks the current Riot ID; the new-game path stays two calls. */
  includeLabel: boolean
  trigger: 'new_game' | 'daily'
  now: Date
  sleep?: (ms: number) => Promise<void>
}): Promise<RefreshAccountResult> {
  const fail = (error: RiotError): RefreshAccountResult => {
    logger.warn('riot_account.refresh', {
      riotAccountId: account.riotAccountId,
      error: error.kind,
      trigger,
    })
    return { ok: false, error }
  }

  const summoner = await budgeted(bucket, sleep, () =>
    riot.getSummonerByPuuid({ puuid: account.puuid, platform: account.platform }),
  )
  if (!summoner.ok) return fail(summoner.error)

  const ranks = await budgeted(bucket, sleep, () =>
    riot.getRanksByPuuid({ puuid: account.puuid, platform: account.platform }),
  )
  if (!ranks.ok) return fail(ranks.error)

  let identity: Awaited<ReturnType<RiotClient['getAccountByPuuid']>> | undefined
  if (includeLabel) {
    identity = await budgeted(bucket, sleep, () =>
      riot.getAccountByPuuid({ puuid: account.puuid, platform: account.platform }),
    )
    if (!identity.ok) return fail(identity.error)
  }

  const decision = decideRefresh({ summoner, ranks, account: identity, now })
  if (!decision.ok) return fail(decision.error)

  const updates: Partial<typeof riotAccounts.$inferInsert> = { ...decision.snapshot }
  if (
    decision.label !== null &&
    (decision.label.gameName !== account.gameName || decision.label.tagLine !== account.tagLine)
  ) {
    updates.gameName = decision.label.gameName
    updates.tagLine = decision.label.tagLine
  }

  await db.transaction(async (tx) => {
    const latestRows = await tx
      .selectDistinctOn([rankHistory.queue], {
        queue: rankHistory.queue,
        tier: rankHistory.tier,
        division: rankHistory.division,
        lp: rankHistory.lp,
      })
      .from(rankHistory)
      .where(eq(rankHistory.riotAccountId, account.riotAccountId))
      .orderBy(rankHistory.queue, desc(rankHistory.recordedAt))

    const latest: RankHistoryLatest = {}
    for (const latestRow of latestRows) {
      latest[latestRow.queue] = {
        tier: latestRow.tier,
        division: latestRow.division,
        lp: latestRow.lp,
      }
    }

    const changes = decideRankHistoryChanges({
      latest,
      snapshot: decision.snapshot,
      now,
    })

    await tx.update(riotAccounts).set(updates).where(eq(riotAccounts.id, account.riotAccountId))

    if (changes.length > 0) {
      await tx.insert(rankHistory).values(
        changes.map((change) => ({
          id: crypto.randomUUID(),
          riotAccountId: account.riotAccountId,
          ...change,
        })),
      )
    }
  })

  return { ok: true }
}
