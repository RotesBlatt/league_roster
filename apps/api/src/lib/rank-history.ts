import { type Division, QUEUES, type Queue, type Tier } from '@lol/shared'

/**
 * Change-only rank history (rank-history.md §2).
 *
 * Pure: the refresh path reads the latest stored row per queue and passes the new snapshot in;
 * this decides which queues changed. Idle refreshes write nothing, and each queue is compared on
 * its own because solo can move while flex stays put.
 */

export type RankValue = {
  tier: Tier | null
  division: Division | null
  lp: number | null
}

export type RankHistorySnapshot = {
  soloTier: Tier | null
  soloDivision: Division | null
  soloLP: number | null
  flexTier: Tier | null
  flexDivision: Division | null
  flexLP: number | null
  ranked5Tier: Tier | null
  ranked5Division: Division | null
  ranked5LP: number | null
}

/** Latest stored value per queue; an absent queue means no history row yet. */
export type RankHistoryLatest = Partial<Record<Queue, RankValue>>

export type RankHistoryChange = RankValue & {
  queue: Queue
  recordedAt: Date
}

function valuesFor(snapshot: RankHistorySnapshot, queue: Queue): RankValue {
  const raw =
    queue === 'solo'
      ? { tier: snapshot.soloTier, division: snapshot.soloDivision, lp: snapshot.soloLP }
      : queue === 'flex'
        ? { tier: snapshot.flexTier, division: snapshot.flexDivision, lp: snapshot.flexLP }
        : { tier: snapshot.ranked5Tier, division: snapshot.ranked5Division, lp: snapshot.ranked5LP }

  // Unranked is one state: the three fields stay in step so a null tier can never carry LP.
  if (raw.tier === null) return { tier: null, division: null, lp: null }
  return raw
}

function changed(previous: RankValue | undefined, next: RankValue): boolean {
  if (previous === undefined) return next.tier !== null
  return (
    previous.tier !== next.tier || previous.division !== next.division || previous.lp !== next.lp
  )
}

export function decideRankHistoryChanges({
  latest,
  snapshot,
  now,
}: {
  latest: RankHistoryLatest
  snapshot: RankHistorySnapshot
  now: Date
}): RankHistoryChange[] {
  const changes: RankHistoryChange[] = []

  for (const queue of QUEUES) {
    const next = valuesFor(snapshot, queue)
    if (!changed(latest[queue], next)) continue
    changes.push({ queue, ...next, recordedAt: now })
  }

  return changes
}
