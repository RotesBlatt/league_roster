import { canDeleteMatchday, type MatchdayStatus } from '@lol/shared'
import {
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Loader,
  Menu,
  Modal,
  Paper,
  Progress,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useDeleteMatchday, useMatchdays, useMe, useUpdateMatchday } from '../api/hooks.ts'
import { messageOf } from '../api/result.ts'
import { MatchdayDetail } from '../components/matchdays/MatchdayDetail.tsx'
import { NewMatchdayForm } from '../components/matchdays/NewMatchdayForm.tsx'
import {
  bilanzRange,
  bilanzRows,
  DEFAULT_WINDOW_DAYS,
  defaultMatchdayId,
  filterByRange,
  formatDayLabel,
  outcomeBadge,
  scoreText,
  splitByUpcoming,
  summarizeList,
  typeLabel,
} from '../lib/matchdays/archive.ts'
import { archiveAction } from '../lib/matchdays/metadata.ts'
import { formatMinute } from '../lib/planner/availability-grid.ts'
import styles from './MatchesPage.module.css'

/**
 * The matchday record, one page (matchdays.md §1, §10, §13, §14): **the Bilanz inside the header,
 * the selected matchday below, the fixtures underneath** — the sheet's layout, because that is how a team
 * reviews a season.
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

  const selectedId = params.get('match') ?? defaultMatchdayId(visible, today)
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
      {/* the page's identity, spread across one full-width band (§19 #2): title left, the
          Bilanz, the window toggle and the create action right */}
      <Paper withBorder p="sm" data-testid="matches-header">
        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
          <Group gap="md" align="center" wrap="wrap">
            <Title order={2}>Matches</Title>
            {/*
             * Per type, never combined (§10.2): a scrim win is not a league win. Matches and games
             * stay different numbers (§10.1), and `0/0` renders as `—`, not `0 %` (§10.3). Compact
             * content-sized cells — not equal-width cards that stretch a lone type across the row.
             */}
            {bilanz.length > 0 ? (
              <>
                <Divider orientation="vertical" h="2.5rem" />
                <Group gap={0} align="stretch" wrap="wrap" data-testid="bilanz-strip">
                  {bilanz.map((row, index) => (
                    <Box
                      key={row.type}
                      data-testid={`bilanz-${row.type}`}
                      px="md"
                      py={0}
                      miw={180}
                      style={{
                        borderLeft:
                          index > 0 ? '1px solid var(--mantine-color-default-border)' : undefined,
                      }}
                    >
                      <Stack gap={2}>
                        <Group gap="xs" align="baseline" wrap="nowrap">
                          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                            {row.label}
                          </Text>
                          <Text fw={700} size="sm" lh={1.1}>
                            {row.matchesText}
                          </Text>
                        </Group>
                        <Text size="xs" c="dimmed" lh={1.1}>
                          Games {row.gamesText} · {row.winrateText}
                          {row.unplayedText ? ` · ${row.unplayedText}` : ''}
                        </Text>
                        <Progress
                          value={(row.winrate ?? 0) * 100}
                          size={3}
                          radius="xl"
                          color="brand"
                          aria-label={`${row.label} Game-Winrate`}
                        />
                      </Stack>
                    </Box>
                  ))}
                </Group>
              </>
            ) : null}
          </Group>
          <Group gap="xs" wrap="wrap" align="center">
            <SegmentedControl
              size="xs"
              value={showAll ? 'all' : 'window'}
              onChange={(value) => setShowAll(value === 'all')}
              data={[
                { value: 'window', label: `Letzte ${DEFAULT_WINDOW_DAYS} Tage` },
                { value: 'all', label: 'Alle' },
              ]}
            />
            <Button size="xs" variant="light" onClick={() => setCreating(true)}>
              + Match
            </Button>
          </Group>
        </Group>
      </Paper>

      {/* the selected matchday, or a sentence instead of an empty card */}
      {selectedId !== null ? (
        <MatchdayDetail slug={slug} matchId={selectedId} />
      ) : (
        <Paper withBorder p="md">
          <Text size="sm" c="dimmed">
            Noch kein Matchday — „+ Match“ legt den ersten an.
          </Text>
        </Paper>
      )}

      {/*
       * Two columns side by side (§19 #10): "what is next" beside "what happened", one glance.
       * They stack on narrow screens — two tables side by side on a phone would be cramped.
       */}
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm" data-testid="fixture-columns">
        <FixtureList
          title="Anstehend"
          rows={upcoming}
          selectedId={selectedId}
          onSelect={select}
          slug={slug}
          onDeleted={onDeleted}
          empty="Nichts geplant."
        />

        <FixtureList
          title="Vergangen"
          rows={past}
          selectedId={selectedId}
          onSelect={select}
          slug={slug}
          onDeleted={onDeleted}
          empty="Noch keine gespielten Matchdays in diesem Zeitraum."
        />
      </SimpleGrid>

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
  score: { wins: number; losses: number; played: number }
  outcome: string
  /** the row menu gates archive/delete by status and creator (§12, §19 #7) */
  status: MatchdayStatus
  createdBy: string | null
}

/**
 * One list of fixtures (§13). "Ansehen" is the switch: it only sets `?match=`, so the detail above
 * changes without a navigation and the list stays where it is — the thing a spreadsheet cannot do.
 */
function FixtureList({
  title,
  rows,
  selectedId,
  onSelect,
  slug,
  onDeleted,
  empty,
}: {
  title: string
  rows: FixtureRowData[]
  selectedId: string | null
  onSelect: (id: string) => void
  slug: string
  onDeleted: (id: string) => void
  empty: string
}) {
  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          <Text fw={600} tt="uppercase" size="sm">
            {title}
          </Text>
        </Group>

        {rows.length === 0 ? (
          <Text size="sm" c="dimmed">
            {empty}
          </Text>
        ) : (
          <Table highlightOnHover verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Datum</Table.Th>
                <Table.Th>Typ</Table.Th>
                <Table.Th>Gegner</Table.Th>
                <Table.Th>Ergebnis</Table.Th>
                <Table.Th>Games</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((row) => (
                <FixtureRow
                  key={row.id}
                  row={row}
                  selected={row.id === selectedId}
                  onSelect={onSelect}
                  slug={slug}
                  onDeleted={onDeleted}
                />
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Paper>
  )
}

/**
 * One fixture row (§13) — and its right-click menu (§19 #7): **Ansehen plus the header actions,
 * without switching the detail first.** Archive and delete carry the same shared creator-or-captain
 * gate the server enforces (§12); for a member who may not use them they are greyed out, not
 * hidden — the menu is the same shape for everyone, and delete asks twice, inside the open menu.
 */
function FixtureRow({
  row,
  slug,
  selected,
  onSelect,
  onDeleted,
}: {
  row: FixtureRowData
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
    <Menu shadow="md" width={180}>
      <Menu.ContextMenu>
        <Table.Tr
          className={styles.row}
          data-selected={selected ? 'true' : undefined}
          aria-current={selected ? 'true' : undefined}
        >
          <Table.Td>
            <Text size="sm">
              {formatDayLabel(row.playDate)} · {formatMinute(row.startMinute)}
            </Text>
          </Table.Td>
          <Table.Td>
            <Badge size="xs" variant="light">
              {typeLabel(row.type, row.typeLabel)}
            </Badge>
          </Table.Td>
          <Table.Td>
            <Text size="sm" fw={selected ? 700 : 400}>
              {row.opponentName ?? '—'}
            </Text>
          </Table.Td>
          <Table.Td>
            <Group gap={6} wrap="nowrap">
              <Text size="sm" ff="monospace">
                {scoreText(row.score)}
              </Text>
              <Badge size="xs" color={badge.color} variant="light">
                {badge.short}
              </Badge>
            </Group>
          </Table.Td>
          <Table.Td>
            <Text size="sm" c="dimmed">
              {row.score.played}
            </Text>
          </Table.Td>
          <Table.Td>
            <Button
              size="compact-xs"
              variant={selected ? 'filled' : 'subtle'}
              onClick={() => onSelect(row.id)}
            >
              Ansehen
            </Button>
          </Table.Td>
        </Table.Tr>
      </Menu.ContextMenu>

      <Menu.Dropdown>
        <Menu.Item onClick={() => onSelect(row.id)}>Ansehen</Menu.Item>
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
          {confirmDelete ? 'Wirklich löschen' : 'Löschen'}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}
