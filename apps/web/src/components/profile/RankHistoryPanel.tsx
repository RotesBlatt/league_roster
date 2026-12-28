import type { Queue } from '@lol/shared'
import { Alert, Text } from '@mantine/core'
import { IconAlertCircle } from '@tabler/icons-react'
import { type CSSProperties, useState } from 'react'
import { useRankHistory } from '../../api/hooks.ts'
import {
  buildRankCharts,
  type RankChart,
  type RankChartPoint,
} from '../../lib/profile/rank-chart.ts'
import {
  RANK_QUEUE_LABELS,
  rankHistoryDateLabel,
  rankHistoryEntryLabel,
  rankHistoryRankLabel,
} from '../../lib/profile/rank-history.ts'
import { RankEmblem } from '../ui/RankEmblem.tsx'
import styles from './RankHistoryPanel.module.css'

const CHART_OPTIONS = { width: 300, height: 170 } as const

/**
 * One account's expanded trend (rank-history.md §5): an interactive SVG chart over the combined
 * ladder score, with a tier-labelled y axis and dated x axis. The chart loads only while expanded;
 * hovering a point or a line shows that point's queue, emblem, rank, LP and date. The change log is
 * gone — the tooltip carries the detail.
 */
export function RankHistoryPanel({
  accountId,
  expanded,
}: {
  accountId: string
  expanded: boolean
}) {
  const history = useRankHistory(accountId, expanded)

  if (!expanded) return null
  if (history.isPending) {
    return (
      <Text size="sm" c="dimmed">
        Loading rank history…
      </Text>
    )
  }
  if (history.isError) {
    return (
      <Alert color="red" icon={<IconAlertCircle size={16} />} role="alert">
        {history.error.message}
      </Alert>
    )
  }

  const rows = history.data
  if (rows.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No rank changes recorded yet.
      </Text>
    )
  }

  const charts = buildRankCharts(rows, CHART_OPTIONS)
  if (charts.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No ranked points to plot yet.
      </Text>
    )
  }

  return (
    <div className={styles.grid}>
      {charts.map((chart) => {
        const queue = chart.series[0]?.queue
        if (queue === undefined) return null
        return <RankChartSvg key={queue} queue={queue} chart={chart} />
      })}
    </div>
  )
}

function tooltipStyle(chart: RankChart, point: RankChartPoint): CSSProperties {
  const left = (point.x / chart.width) * 100
  const top = (point.y / chart.height) * 100
  const translateX = left < 22 ? '0' : left > 78 ? '-100%' : '-50%'
  const translateY = top < 40 ? '12px' : 'calc(-100% - 12px)'
  return {
    left: `${left}%`,
    top: `${top}%`,
    transform: `translate(${translateX}, ${translateY})`,
  }
}

function RankChartSvg({ queue, chart }: { queue: Queue; chart: RankChart }) {
  const [active, setActive] = useState<{ queue: Queue; point: RankChartPoint } | null>(null)
  const activeLabel = active === null ? '' : rankHistoryEntryLabel(active.queue, active.point)

  return (
    <div className={styles.chartWrap}>
      <div className={styles.cardHeader}>
        <span className={`${styles.legendItem} ${styles[queue]}`}>
          <span className={styles.dot} aria-hidden="true" />
          {RANK_QUEUE_LABELS[queue]}
        </span>
      </div>

      <div className={styles.plotWrap}>
        <svg
          className={styles.chart}
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          role="img"
          aria-label="Rank history chart"
          onMouseLeave={() => setActive(null)}
        >
          <g className={styles.axis}>
            {chart.yTicks.map((tick) => (
              <g key={tick.score}>
                <line
                  className={styles.gridLine}
                  x1={chart.plot.left}
                  x2={chart.plot.right}
                  y1={tick.y}
                  y2={tick.y}
                />
                <text
                  className={styles.yLabel}
                  x={chart.plot.left - 8}
                  y={tick.y + 4}
                  textAnchor="end"
                >
                  {tick.label}
                </text>
              </g>
            ))}

            <line
              className={styles.axisLine}
              x1={chart.plot.left}
              x2={chart.plot.left}
              y1={chart.plot.top}
              y2={chart.plot.bottom}
            />
            <line
              className={styles.axisLine}
              x1={chart.plot.left}
              x2={chart.plot.right}
              y1={chart.plot.bottom}
              y2={chart.plot.bottom}
            />

            {chart.xTicks.map((tick, index) => (
              <g key={`x-${tick.x}`}>
                <line
                  className={styles.tickMark}
                  x1={tick.x}
                  x2={tick.x}
                  y1={chart.plot.bottom}
                  y2={chart.plot.bottom + 4}
                />
                <text
                  className={styles.xLabel}
                  x={tick.x}
                  y={chart.plot.bottom + 16}
                  textAnchor={
                    index === 0 ? 'start' : index === chart.xTicks.length - 1 ? 'end' : 'middle'
                  }
                >
                  {tick.label}
                </text>
              </g>
            ))}

            <text className={styles.axisTitle} x={8} y={12}>
              Rank
            </text>
            <text
              className={styles.axisTitle}
              x={chart.plot.right}
              y={chart.height - 2}
              textAnchor="end"
            >
              Date
            </text>
          </g>

          {chart.series.map((series) => (
            <g key={series.queue} className={styles[series.queue]}>
              {series.segments.map((segment) => {
                const activate = (point: RankChartPoint) => () =>
                  setActive({ queue: series.queue, point })

                return (
                  <g key={`segment-${series.queue}-${segment[0]?.recordedAt}`}>
                    {segment.length > 1 ? (
                      <polyline
                        className={styles.line}
                        points={segment.map((point) => `${point.x},${point.y}`).join(' ')}
                      />
                    ) : null}

                    {segment.slice(1).map((point, index) => {
                      const previousPoint = segment[index]
                      if (previousPoint === undefined) return null
                      return (
                        // biome-ignore lint/a11y/noStaticElementInteractions: the line is a mouse hit target over the SVG path; the point circles are the keyboard-focusable controls
                        <line
                          key={`hit-${previousPoint.recordedAt}-${point.recordedAt}`}
                          className={styles.hitLine}
                          x1={previousPoint.x}
                          y1={previousPoint.y}
                          x2={point.x}
                          y2={point.y}
                          data-rank-line=""
                          onMouseEnter={activate(previousPoint)}
                          onClick={activate(previousPoint)}
                        />
                      )
                    })}

                    {segment.map((point) => {
                      const label = rankHistoryEntryLabel(series.queue, point)
                      const isActive =
                        active?.queue === series.queue &&
                        active.point.recordedAt === point.recordedAt
                      return (
                        <g key={`${series.queue}-${point.recordedAt}-${point.x}`}>
                          <circle
                            className={`${styles.point} ${isActive ? styles.pointActive : ''}`}
                            cx={point.x}
                            cy={point.y}
                            r={isActive ? 5 : 4}
                          />
                          {/* biome-ignore lint/a11y/useSemanticElements: chart points are SVG circles inside the chart coordinate space; a button cannot sit at an SVG point */}
                          <circle
                            className={styles.hit}
                            cx={point.x}
                            cy={point.y}
                            r={12}
                            tabIndex={0}
                            role="button"
                            aria-label={label}
                            data-rank-point=""
                            onMouseEnter={activate(point)}
                            onFocus={activate(point)}
                            onBlur={() => setActive(null)}
                            onClick={activate(point)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault()
                                activate(point)()
                              }
                            }}
                          />
                        </g>
                      )
                    })}
                  </g>
                )
              })}
            </g>
          ))}
        </svg>

        {active ? (
          <div
            className={styles.tooltip}
            style={tooltipStyle(chart, active.point)}
            aria-hidden="true"
          >
            <div className={styles.tooltipTitle}>{RANK_QUEUE_LABELS[active.queue]}</div>
            <div className={styles.tooltipRank}>
              <RankEmblem tier={active.point.tier} size={56} />
              {rankHistoryRankLabel(active.point)}
            </div>
            <div className={styles.tooltipDate}>
              {rankHistoryDateLabel(active.point.recordedAt)}
            </div>
          </div>
        ) : null}
      </div>

      <p className={styles.srOnly} role="status" aria-live="polite">
        {activeLabel}
      </p>
    </div>
  )
}
