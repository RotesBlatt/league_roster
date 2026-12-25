import { canDeleteMatchday, type MatchdayStatus } from '@lol/shared'
import { ActionIcon, Loader, Menu, Modal, Paper, Progress, Stack, Text } from '@mantine/core'
import { IconCalendarWeek, IconDotsVertical, IconSwords } from '@tabler/icons-react'
import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useDeleteMatchday, useMatchdays, useMe, useUpdateMatchday } from '../api/hooks.ts'
import { messageOf } from '../api/result.ts'
import { MatchdayDetail } from '../components/matchdays/MatchdayDetail.tsx'
import { NewMatchdayForm } from '../components/matchdays/NewMatchdayForm.tsx'
import { Button } from '../components/ui/Button.tsx'
import { MetricCard } from '../components/ui/MetricCard.tsx'
import { PageHeader } from '../components/ui/PageHeader.tsx'
import { Panel } from '../components/ui/Panel.tsx'
import { SectionLabel } from '../components/ui/SectionLabel.tsx'
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx'
import { Tag } from '../components/ui/Tag.tsx'
import {
  bilanzRange,
  bilanzRows,
  DEFAULT_WINDOW_DAYS,
  defaultMatchdayId,
  filterByRange,
  formatDayLabel,
  outcomeBadge,
  splitByUpcoming,
  summarizeList,
  typeLabel,
} from '../lib/matchdays/archive.ts'
import { h2hSummary } from '../lib/matchdays/h2h.ts'
import { archiveAction } from '../lib/matchdays/metadata.ts'
import { formatMinute } from '../lib/planner/availability-grid.ts'
import styles from './MatchesPage.module.css'

/**
 * The matchday record, one page (matchdays.md §1, §10, §13; ui-rework slice 7): the Bilanz as a
 * metric strip, then **master-detail** — the fixture list on the left, the selected matchday on the
 * right. The list is the navigation, the detail is the reading; the sheet's two columns, not two
 * stacked tables.
 *
 * Three decisions worth seeing at a glance:
 *
 * - the selection lives in the URL (`?match=<id>`), so a link to a scrim is a link a teammate can be
 *   sent; with no selection the **next** matchday opens (§13), and today counts as upcoming;
 * - the window is built from the **team's** today, which the list returns (§7), never from the
 *   browser's clock; the API's `from`/`to` are for an explicit range someone shares;
 * - the score, the outcome and the Bilanz are all **derived** — this page sums what it is given and
 *   never re-types a result (§4, §10).
 */
export function MatchesPage() {
  const { slug = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const [showAll, setShowAll] = useState(false)
  const [creating, setCreating] = useState(false)
  const list = useMatchdays(slug)

  if (list.isPending) return <Loader size="sm" />
  if (list.isError) return <Text c="red">{messageOf(list.error)}</Text>

  const today = list.data?.today ?? ''
  const all = list.data?.matchdays ?? []
  // one window for the whole page: the Bilanz and the lists may not disagree about what is shown
  const visible = filterByRange(all, showAll ? null : bilanzRange(today))
  const bilanz = bilanzRows(summarizeList(visible))
  const { upcoming, past } = splitByUpcoming(visible, today)
  const next = upcoming[0]

  const selectedId = params.get('match') ?? defaultMatchdayId(visible, today)
  // the H2H tag reads the whole rivalry, never the Bilanz window
  const selectedRow = all.find((row) => row.id === selectedId)
  const h2h = selectedRow === undefined ? null : h2hSummary(all, selectedRow.opponentId)
  const select = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('match', id)
    setParams(next)
  }
  /** a deleted row that was open must not leave the detail pointing at a 404 */
  const onDeleted = (id: string) => {
    if (params.get('match') === id) {
      const next = new URLSearchParams(params)
      next.delete('match')
      setParams(next)
    }
  }

  return (
    <Stack gap="lg">
      {/* the page's identity: title left, the window toggle and the create action right */}
      <PageHeader
        title="Matches"
        testId="matches-header"
        actions={
          <>
            <SegmentedControl
              value={showAll ? 'all' : 'window'}
              onChange={(value) => setShowAll(value === 'all')}
              ariaLabel="Matchday window"
              items={[
                { label: `Last ${DEFAULT_WINDOW_DAYS} days`, value: 'window' },
                { label: 'All', value: 'all' },
              ]}
            />
            <Button variant="primary" onClick={() => setCreating(true)}>
              + Match
            </Button>
          </>
        }
      />

      {/*
       * The Bilanz as the metric strip (§10, slice 7): one card per type, never combined (§10.2) —
       * a scrim win is not a league win — with the winrate bar kept inside the card, and the next
       * fixture beside them. Matches and games stay different numbers (§10.1), and `0/0` renders as
       * `—`, not `0 %` (§10.3).
       */}
      <div className={styles.metrics} data-testid="metric-strip">
        {bilanz.map((row) => (
          <MetricCard
            key={row.type}
            icon={<IconSwords size={16} />}
            label={row.label}
            value={row.matchesText}
            meta={
              <>
                <span>
                  {`Games ${row.gamesText} · ${row.winrateText}${
                    row.unplayedText ? ` · ${row.unplayedText}` : ''
                  }`}
                </span>
                <Progress
                  value={(row.winrate ?? 0) * 100}
                  size={3}
                  radius="xl"
                  color="brand"
                  aria-label={`${row.label} Game-Winrate`}
                />
              </>
            }
          />
        ))}
        {next ? (
          <MetricCard
            accent="cyan"
            icon={<IconCalendarWeek size={16} />}
            label="Next fixture"
            value={`${formatDayLabel(next.playDate)} · ${formatMinute(next.startMinute)}`}
            meta={`vs. ${next.opponentName ?? '—'} · Bo${next.bestOf}`}
          />
        ) : null}
      </div>

      {/*
       * Master-detail (§13, slice 7): the list navigates, the detail reads. Below `md` the two
       * stack — list on top — because two columns on a phone would be the cramped thing again.
       */}
      <div className={styles.layout}>
        <Panel className={styles.list} data-testid="match-list">
          <SectionLabel as="div" className={styles.listLabel}>
            Upcoming
          </SectionLabel>
          {upcoming.length === 0 ? (
            <Text size="sm" c="dimmed" className={styles.empty}>
              Nothing scheduled.
            </Text>
          ) : (
            upcoming.map((row) => (
              <FixtureItem
                key={row.id}
                row={row}
                upcoming
                selected={row.id === selectedId}
                onSelect={select}
                slug={slug}
                onDeleted={onDeleted}
              />
            ))
          )}

          <SectionLabel as="div" className={`${styles.listLabel} ${styles.sectionSpacer}`}>
            Past
          </SectionLabel>
          {past.length === 0 ? (
            <Text size="sm" c="dimmed" className={styles.empty}>
              No played matchdays in this window.
            </Text>
          ) : (
            past.map((row) => (
              <FixtureItem
                key={row.id}
                row={row}
                selected={row.id === selectedId}
                onSelect={select}
                slug={slug}
                onDeleted={onDeleted}
              />
            ))
          )}
        </Panel>

        {/* the selected matchday, or a sentence instead of an empty card */}
        <section data-testid="match-detail">
          {selectedId !== null ? (
            <MatchdayDetail slug={slug} matchId={selectedId} h2h={h2h} />
          ) : (
            <Paper withBorder p="md">
              <Text size="sm" c="dimmed">
                No matchdays yet — „+ Match“ creates the first one.
              </Text>
            </Paper>
          )}
        </section>
      </div>

      <Modal opened={creating} onClose={() => setCreating(false)} title="Neuer Matchday" size="lg">
        <NewMatchdayForm slug={slug} today={today} onDone={() => setCreating(false)} />
      </Modal>
    </Stack>
  )
}

interface FixtureRowData {
  id: string
  opponentName: string | null
  type: string
  typeLabel: string | null
  playDate: string
  startMinute: number
  bestOf: number
  score: { wins: number; losses: number; played: number }
  outcome: string
  /** the row menu gates archive/delete by status and creator (§12, §19 #7) */
  status: MatchdayStatus
  createdBy: string | null
}

/**
 * One fixture item (§13) — and its ⋯ menu (§19 #7): **View plus the row actions, without switching
 * the detail first.** Archive and delete carry the same shared creator-or-captain gate the server
 * enforces (§12); for a member who may not use them they are greyed out, not hidden — the menu is
 * the same shape for everyone, and delete asks twice, inside the open menu.
 */
function FixtureItem({
  row,
  upcoming,
  slug,
  selected,
  onSelect,
  onDeleted,
}: {
  row: FixtureRowData
  /** which list the item sits in — the tag follows the list, not a re-derived guess */
  upcoming?: boolean
  slug: string
  selected: boolean
  onSelect: (id: string) => void
  onDeleted: (id: string) => void
}) {
  const me = useMe()
  const update = useUpdateMatchday(slug, row.id)
  const remove = useDeleteMatchday(slug)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const mayDelete = me.data
    ? canDeleteMatchday({
        userId: me.data.id,
        createdBy: row.createdBy,
        isCaptain: me.data.role === 'captain',
      })
    : false
  const archive = archiveAction(row.status)
  const badge = outcomeBadge(row.outcome)

  return (
    <div className={styles.item}>
      <button
        type="button"
        className={styles.itemMain}
        data-selected={selected ? 'true' : undefined}
        aria-current={selected ? 'true' : undefined}
        onClick={() => onSelect(row.id)}
      >
        <span className={styles.itemTop}>
          <span className={styles.opponent}>{row.opponentName ?? '—'}</span>
          {upcoming ? (
            <Tag tone="muted" shape="chip">
              upcoming
            </Tag>
          ) : (
            <Tag tone={badge.tone} shape="chip">
              {badge.short}
            </Tag>
          )}
        </span>
        <span className={styles.meta}>
          {`${typeLabel(row.type, row.typeLabel)} · ${formatDayLabel(row.playDate)} · ${formatMinute(
            row.startMinute,
          )} · Bo${row.bestOf}`}
        </span>
      </button>

      <Menu position="bottom-end" width={180} withinPortal>
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            size="lg"
            aria-label={`Row actions for ${row.opponentName ?? 'matchday'}`}
          >
            <IconDotsVertical size={18} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item onClick={() => onSelect(row.id)}>View</Menu.Item>
          <Menu.Item disabled={!mayDelete} onClick={() => update.mutate({ status: archive.next })}>
            {archive.label}
          </Menu.Item>
          <Menu.Item
            color="red"
            disabled={!mayDelete}
            // the first tap only asks — the menu stays open until the row actually goes
            closeMenuOnClick={confirmDelete}
            onClick={() => {
              if (confirmDelete) {
                remove.mutate(row.id, { onSuccess: () => onDeleted(row.id) })
              } else {
                setConfirmDelete(true)
              }
            }}
          >
            {confirmDelete ? 'Confirm delete' : 'Delete'}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  )
}
