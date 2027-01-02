import type { RankHistoryDto } from '@lol/api/schema-types'
import { type Division, ladderScore, QUEUES, type Queue, TIERS, type Tier } from '@lol/shared'
import type { Locale } from '@paraglide/runtime.js'
import { TIER_LABELS } from './rank.ts'
import { rankHistoryShortDateLabel } from './rank-history.ts'

/**
 * Rank history rows → SVG chart geometry with axes (rank-history.md §5).
 *
 * Pure so the scaling is tested without a DOM: points are placed by timestamp on x and by the
 * shared ladder score on y. The y axis snaps to tier boundaries and labels them, so the plot says
 * which ranks it covers; the x axis carries dates. An unranked row has no y, so it breaks that
 * queue's line instead of drawing a fake zero.
 */

export type RankChartPoint = {
  x: number
  y: number
  recordedAt: number
  score: number
  tier: Tier
  division: Division | null
  lp: number | null
}

export type RankChartSeries = {
  queue: Queue
  /** Each segment is a run of ranked points; unranked rows start a new segment. */
  segments: RankChartPoint[][]
}

export type RankChartXTick = {
  x: number
  label: string
}

export type RankChartYTick = {
  y: number
  score: number
  label: string
}

export type RankChartPlot = {
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

export type RankChart = {
  width: number
  height: number
  plot: RankChartPlot
  series: RankChartSeries[]
  minTime: number
  maxTime: number
  minScore: number
  maxScore: number
  xTicks: RankChartXTick[]
  yTicks: RankChartYTick[]
}

export type RankChartMargin = {
  top: number
  right: number
  bottom: number
  left: number
}

export type RankChartOptions = {
  width: number
  height: number
  margin?: Partial<RankChartMargin>
  /** Shared across per-queue graphs so their date axes line up. */
  timeDomain?: { minTime: number; maxTime: number }
  /** The axis dates read in this locale; omitted means the reader's. */
  locale?: Locale
}

const DEFAULT_MARGIN: RankChartMargin = { top: 20, right: 16, bottom: 32, left: 56 }
const TIER_STEP = 400
const MASTER_FLOOR = 2800
const DAY_MS = 86_400_000

export function buildRankCharts(
  rows: readonly RankHistoryDto[],
  options: RankChartOptions,
): RankChart[] {
  if (rows.length === 0) return []

  const timeDomain = {
    minTime: Math.min(...rows.map((row) => row.recordedAt)),
    maxTime: Math.max(...rows.map((row) => row.recordedAt)),
  }

  const charts: RankChart[] = []
  for (const queue of QUEUES) {
    const queueRows = rows.filter((row) => row.queue === queue)
    const chart = buildRankChart(queueRows, { ...options, timeDomain })
    if (chart) charts.push(chart)
  }
  return charts
}

export function buildRankChart(
  rows: readonly RankHistoryDto[],
  { width, height, margin: marginOverrides, timeDomain, locale }: RankChartOptions,
): RankChart | null {
  if (rows.length === 0) return null

  const margin = { ...DEFAULT_MARGIN, ...marginOverrides }
  const plot: RankChartPlot = {
    left: margin.left,
    right: width - margin.right,
    top: margin.top,
    bottom: height - margin.bottom,
    width: Math.max(0, width - margin.left - margin.right),
    height: Math.max(0, height - margin.top - margin.bottom),
  }

  const minTime = timeDomain?.minTime ?? Math.min(...rows.map((row) => row.recordedAt))
  const maxTime = timeDomain?.maxTime ?? Math.max(...rows.map((row) => row.recordedAt))

  const byQueue = new Map<Queue, RankHistoryDto[]>()
  for (const row of rows) {
    const queueRows = byQueue.get(row.queue) ?? []
    queueRows.push(row)
    byQueue.set(row.queue, queueRows)
  }

  const prepared: {
    queue: Queue
    points: { row: RankHistoryDto; score: number | null }[]
  }[] = []
  const scores: number[] = []

  for (const queue of QUEUES) {
    const queueRows = byQueue.get(queue)
    if (!queueRows) continue

    const points = [...queueRows]
      .sort((a, b) => a.recordedAt - b.recordedAt)
      .map((row) => ({
        row,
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

  // Snap to tier boundaries so the y axis labels real tiers instead of arbitrary score values.
  const yMin = Math.min(MASTER_FLOOR, Math.floor(minScore / TIER_STEP) * TIER_STEP)
  let yMax =
    maxScore >= MASTER_FLOOR
      ? Math.max(MASTER_FLOOR, Math.ceil(maxScore / 100) * 100)
      : Math.ceil(maxScore / TIER_STEP) * TIER_STEP
  if (yMax === yMin) yMax = yMin + TIER_STEP

  const xFor = (recordedAt: number) =>
    maxTime === minTime
      ? plot.left + plot.width / 2
      : plot.left + ((recordedAt - minTime) / (maxTime - minTime)) * plot.width

  const yFor = (score: number) =>
    plot.top + plot.height - ((score - yMin) / (yMax - yMin)) * plot.height

  const series: RankChartSeries[] = prepared.map(({ queue, points }) => {
    const segments: RankChartPoint[][] = []
    let current: RankChartPoint[] = []

    for (const point of points) {
      if (point.score === null || point.row.tier === null) {
        if (current.length > 0) {
          segments.push(current)
          current = []
        }
        continue
      }

      current.push({
        x: xFor(point.row.recordedAt),
        y: yFor(point.score),
        recordedAt: point.row.recordedAt,
        score: point.score,
        tier: point.row.tier,
        division: point.row.division,
        lp: point.row.lp,
      })
    }

    if (current.length > 0) segments.push(current)
    return { queue, segments }
  })

  const xTicks = buildXTicks({ minTime, maxTime, xFor, locale })
  const yTicks = buildYTicks({ yMin, yMax, yFor })

  return {
    width,
    height,
    plot,
    series,
    minTime,
    maxTime,
    minScore,
    maxScore,
    xTicks,
    yTicks,
  }
}

function buildXTicks({
  minTime,
  maxTime,
  xFor,
  locale,
}: {
  minTime: number
  maxTime: number
  xFor: (recordedAt: number) => number
  locale?: Locale
}): RankChartXTick[] {
  const span = maxTime - minTime
  const tickCount = span === 0 ? 1 : span < 2 * DAY_MS ? 2 : 4

  return Array.from({ length: tickCount }, (_, index) => {
    const fraction = tickCount === 1 ? 0.5 : index / (tickCount - 1)
    const recordedAt = minTime + span * fraction
    return {
      x: xFor(recordedAt),
      label: rankHistoryShortDateLabel(Math.round(recordedAt), locale),
    }
  })
}

function buildYTicks({
  yMin,
  yMax,
  yFor,
}: {
  yMin: number
  yMax: number
  yFor: (score: number) => number
}): RankChartYTick[] {
  const ticks: RankChartYTick[] = []
  for (let index = 0; index <= 7; index += 1) {
    const score = index * TIER_STEP
    if (score < yMin || score > yMax) continue
    const tier = TIERS[index]
    const label = index === 7 ? `${TIER_LABELS.MASTER}+` : TIER_LABELS[tier!]
    ticks.push({ y: yFor(score), score, label })
  }
  return ticks
}
