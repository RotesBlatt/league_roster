import type { RankHistoryDto } from '@lol/api/schema-types'
import { ladderScore, QUEUES, type Queue } from '@lol/shared'

/**
 * Rank history rows → SVG chart geometry (rank-history.md §5).
 *
 * Pure so the scaling is tested without a DOM: points are placed by timestamp on x and by the
 * shared ladder score on y. An unranked row has no y, so it breaks that queue's line instead of
 * drawing a fake zero. Unranked timestamps still extend the time domain, leaving the gap visible
 * at the right edge.
 */

export type RankChartPoint = {
  x: number
  y: number
  recordedAt: number
  score: number
}

export type RankChartSeries = {
  queue: Queue
  /** Each segment is a run of ranked points; unranked rows start a new segment. */
  segments: RankChartPoint[][]
}

export type RankChart = {
  width: number
  height: number
  series: RankChartSeries[]
  minTime: number
  maxTime: number
  minScore: number
  maxScore: number
}

export type RankChartOptions = {
  width: number
  height: number
  padding?: number
}

const DEFAULT_PADDING = 8

export function buildRankChart(
  rows: readonly RankHistoryDto[],
  { width, height, padding = DEFAULT_PADDING }: RankChartOptions,
): RankChart | null {
  if (rows.length === 0) return null

  const minTime = Math.min(...rows.map((row) => row.recordedAt))
  const maxTime = Math.max(...rows.map((row) => row.recordedAt))

  const byQueue = new Map<Queue, RankHistoryDto[]>()
  for (const row of rows) {
    const queueRows = byQueue.get(row.queue) ?? []
    queueRows.push(row)
    byQueue.set(row.queue, queueRows)
  }

  const prepared: {
    queue: Queue
    points: { recordedAt: number; score: number | null }[]
  }[] = []
  const scores: number[] = []

  for (const queue of QUEUES) {
    const queueRows = byQueue.get(queue)
    if (!queueRows) continue

    const points = [...queueRows]
      .sort((a, b) => a.recordedAt - b.recordedAt)
      .map((row) => ({
        recordedAt: row.recordedAt,
        score: ladderScore({
          tier: row.tier,
          division: row.division,
          lp: row.lp,
        }),
      }))

    const rankedScores = points
      .map((point) => point.score)
      .filter((score): score is number => score !== null)
    if (rankedScores.length === 0) continue

    scores.push(...rankedScores)
    prepared.push({ queue, points })
  }

  if (prepared.length === 0) return null

  const minScore = Math.min(...scores)
  const maxScore = Math.max(...scores)
  const innerWidth = Math.max(0, width - padding * 2)
  const innerHeight = Math.max(0, height - padding * 2)

  const xFor = (recordedAt: number) =>
    maxTime === minTime
      ? padding + innerWidth / 2
      : padding + ((recordedAt - minTime) / (maxTime - minTime)) * innerWidth

  const yFor = (score: number) =>
    maxScore === minScore
      ? padding + innerHeight / 2
      : padding + innerHeight - ((score - minScore) / (maxScore - minScore)) * innerHeight

  const series: RankChartSeries[] = prepared.map(({ queue, points }) => {
    const segments: RankChartPoint[][] = []
    let current: RankChartPoint[] = []

    for (const point of points) {
      if (point.score === null) {
        if (current.length > 0) {
          segments.push(current)
          current = []
        }
        continue
      }

      current.push({
        x: xFor(point.recordedAt),
        y: yFor(point.score),
        recordedAt: point.recordedAt,
        score: point.score,
      })
    }

    if (current.length > 0) segments.push(current)
    return { queue, segments }
  })

  return { width, height, series, minTime, maxTime, minScore, maxScore }
}
