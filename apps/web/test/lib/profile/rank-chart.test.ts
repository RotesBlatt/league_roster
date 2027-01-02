import { describe, expect, test } from 'bun:test'
import type { RankHistoryDto } from '@lol/api/schema-types'
import { buildRankChart, buildRankCharts } from '../../../src/lib/profile/rank-chart.ts'

const row = (over: Partial<RankHistoryDto>): RankHistoryDto => ({
  queue: 'solo',
  tier: 'GOLD',
  division: 'II',
  lp: 0,
  recordedAt: 0,
  ...over,
})

const options = {
  width: 120,
  height: 60,
  margin: { top: 10, right: 10, bottom: 10, left: 10 },
  locale: 'en' as const,
}

describe('buildRankChart', () => {
  test('no history has no chart', () => {
    expect(buildRankChart([], options)).toBeNull()
  })

  test('history with no ranked point has no chart', () => {
    expect(
      buildRankChart([row({ tier: null, division: null, lp: null, recordedAt: 1000 })], options),
    ).toBeNull()
  })

  test('maps time to x and ladder score to y inside the plot', () => {
    const chart = buildRankChart(
      [
        row({ tier: 'IRON', division: 'IV', lp: 0, recordedAt: 1000 }),
        row({ tier: 'MASTER', division: null, lp: 0, recordedAt: 2000 }),
      ],
      options,
    )

    expect(chart).toMatchObject({
      width: 120,
      height: 60,
      plot: { left: 10, right: 110, top: 10, bottom: 50, width: 100, height: 40 },
      minTime: 1000,
      maxTime: 2000,
      minScore: 0,
      maxScore: 2800,
    })
    expect(chart?.series).toEqual([
      {
        queue: 'solo',
        segments: [
          [
            {
              x: 10,
              y: 50,
              recordedAt: 1000,
              score: 0,
              tier: 'IRON',
              division: 'IV',
              lp: 0,
            },
            {
              x: 110,
              y: 10,
              recordedAt: 2000,
              score: 2800,
              tier: 'MASTER',
              division: null,
              lp: 0,
            },
          ],
        ],
      },
    ])
  })

  test('groups queues in solo, flex, ranked5 order and sorts points by time', () => {
    const chart = buildRankChart(
      [
        row({ queue: 'solo', recordedAt: 2000, tier: 'MASTER', division: null, lp: 0 }),
        row({ queue: 'flex', recordedAt: 1000, tier: 'IRON', division: 'IV', lp: 0 }),
        row({ queue: 'solo', recordedAt: 1000, tier: 'IRON', division: 'IV', lp: 0 }),
      ],
      options,
    )

    expect(chart?.series.map((series) => series.queue)).toEqual(['solo', 'flex'])
    expect(chart?.series[0]?.segments[0]?.map((point) => point.recordedAt)).toEqual([1000, 2000])
  })

  test('an unranked row breaks that queue’s line and leaves other queues alone', () => {
    const chart = buildRankChart(
      [
        row({ queue: 'solo', recordedAt: 1000, tier: 'IRON', division: 'IV', lp: 0 }),
        row({ queue: 'solo', recordedAt: 2000, tier: null, division: null, lp: null }),
        row({ queue: 'solo', recordedAt: 3000, tier: 'BRONZE', division: 'IV', lp: 0 }),
        row({ queue: 'flex', recordedAt: 2000, tier: 'MASTER', division: null, lp: 0 }),
      ],
      options,
    )

    const solo = chart?.series.find((series) => series.queue === 'solo')
    const flex = chart?.series.find((series) => series.queue === 'flex')

    expect(solo?.segments.map((segment) => segment.map((point) => point.recordedAt))).toEqual([
      [1000],
      [3000],
    ])
    expect(flex?.segments.map((segment) => segment.map((point) => point.recordedAt))).toEqual([
      [2000],
    ])
  })

  test('an unranked row still extends the time domain, so the gap lands on the timeline', () => {
    const chart = buildRankChart(
      [
        row({ recordedAt: 1000, tier: 'IRON', division: 'IV', lp: 0 }),
        row({ recordedAt: 2000, tier: null, division: null, lp: null }),
      ],
      options,
    )

    expect(chart?.minTime).toBe(1000)
    expect(chart?.maxTime).toBe(2000)
    expect(chart?.series[0]?.segments[0]?.[0]?.x).toBe(10)
  })

  test('a queue with only unranked rows is omitted', () => {
    const chart = buildRankChart(
      [
        row({ queue: 'solo', recordedAt: 1000, tier: 'IRON', division: 'IV', lp: 0 }),
        row({ queue: 'flex', recordedAt: 1000, tier: null, division: null, lp: null }),
      ],
      options,
    )

    expect(chart?.series.map((series) => series.queue)).toEqual(['solo'])
  })

  test('one point sits in the centre instead of dividing by zero', () => {
    const chart = buildRankChart(
      [row({ recordedAt: 5000, tier: 'GOLD', division: 'II', lp: 0 })],
      options,
    )

    expect(chart?.series[0]?.segments[0]?.[0]).toMatchObject({ x: 60, y: 30, recordedAt: 5000 })
  })

  test('buildRankCharts makes one graph per queue on a shared time domain', () => {
    const charts = buildRankCharts(
      [
        row({ queue: 'solo', recordedAt: 1000, tier: 'IRON', division: 'IV', lp: 0 }),
        row({ queue: 'flex', recordedAt: 3000, tier: 'MASTER', division: null, lp: 0 }),
      ],
      options,
    )

    expect(charts.map((chart) => chart.series[0]?.queue)).toEqual(['solo', 'flex'])
    expect(charts[0]).toMatchObject({ minTime: 1000, maxTime: 3000 })
    expect(charts[1]).toMatchObject({ minTime: 1000, maxTime: 3000 })
  })

  test('the axes label tier boundaries on y and dates on x', () => {
    const chart = buildRankChart(
      [
        row({
          recordedAt: Date.UTC(2026, 11, 1, 12),
          tier: 'IRON',
          division: 'IV',
          lp: 0,
        }),
        row({
          recordedAt: Date.UTC(2026, 11, 28, 12),
          tier: 'MASTER',
          division: null,
          lp: 0,
        }),
      ],
      {
        width: 200,
        height: 120,
        margin: { top: 10, right: 10, bottom: 20, left: 40 },
        locale: 'en',
      },
    )

    expect(chart?.yTicks.map((tick) => tick.label)).toEqual([
      'Iron',
      'Bronze',
      'Silver',
      'Gold',
      'Platinum',
      'Emerald',
      'Diamond',
      'Master+',
    ])
    expect(chart?.yTicks[0]).toMatchObject({ score: 0, y: 100 })
    expect(chart?.yTicks.at(-1)).toMatchObject({ score: 2800, y: 10 })
    expect(chart?.xTicks.map((tick) => tick.label)).toEqual(['1 Dec', '10 Dec', '19 Dec', '28 Dec'])
    expect(chart?.xTicks[0]?.x).toBe(40)
    expect(chart?.xTicks.at(-1)?.x).toBe(190)
  })
})
