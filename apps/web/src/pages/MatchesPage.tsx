import {
  Badge,
  Button,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useCreateMatchday, useMatchdays } from '../api/hooks.ts'
import { messageOf } from '../api/result.ts'
import {
  bilanzRange,
  bilanzRows,
  DEFAULT_WINDOW_DAYS,
  filterByRange,
  outcomeBadge,
  scoreText,
  summarizeList,
  typeLabel,
} from '../lib/matchdays/archive.ts'
import {
  BEST_OF_CHOICES,
  emptyMatchdayDraft,
  formErrors,
  isSubmittable,
  type MatchdayDraft,
  TYPE_CHOICES,
  toBody,
} from '../lib/matchdays/matchday-form.ts'
import { formatMinute } from '../lib/planner/availability-grid.ts'

/**
 * The matchday record (matchdays.md §1, §10, §12): the Bilanz, the fixtures, and the form that makes
 * one. **Any member** creates — the captain is not the team's scheduler.
 *
 * Three decisions worth seeing at a glance:
 *
 * - the window is built from the **team's** today, which the list returns (§7), never from the
 *   browser's clock; the API's `from`/`to` are for an explicit range someone shares;
 * - the score and outcome are **derived** by the API (§4) and never re-typed here — this page only
 *   sums what it is given;
 * - one request. The filter is applied locally because the window cannot be named until `today`
 *   arrives with the same response.
 */
export function MatchesPage() {
  const { slug = '' } = useParams()
  const [showAll, setShowAll] = useState(false)
  const list = useMatchdays(slug)
  const create = useCreateMatchday(slug)
  const [draft, setDraft] = useState<MatchdayDraft | null>(null)

  if (list.isPending) return <Loader size="sm" />
  if (list.isError) return <Text c="red">{messageOf(list.error)}</Text>

  const today = list.data?.today ?? ''
  const all = list.data?.matchdays ?? []
  // one window for the whole page: the Bilanz and the list may not disagree about what is shown
  const visible = filterByRange(all, showAll ? null : bilanzRange(today))
  const bilanz = bilanzRows(summarizeList(visible))

  const form = draft ?? emptyMatchdayDraft(today)
  const errors = formErrors(form)
  const update = (patch: Partial<MatchdayDraft>) => setDraft({ ...form, ...patch })

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="center" wrap="wrap">
        <Title order={2}>Matches</Title>
        <SegmentedControl
          size="xs"
          value={showAll ? 'all' : 'window'}
          onChange={(value) => setShowAll(value === 'all')}
          data={[
            { value: 'window', label: `Letzte ${DEFAULT_WINDOW_DAYS} Tage` },
            { value: 'all', label: 'Alle' },
          ]}
        />
      </Group>

      {/*
       * Per type, never combined (§10.2): a scrim win is not a league win. Matches and games are
       * different numbers and stay different (§10.1); `0/0` renders as `—`, not `0 %` (§10.3).
       */}
      <Paper withBorder p="md">
        <Stack gap="xs">
          <Text fw={600}>Bilanz</Text>
          {bilanz.length === 0 ? (
            <Text size="sm" c="dimmed">
              Noch kein Matchday in diesem Zeitraum.
            </Text>
          ) : (
            <Table striped highlightOnHover>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Wettbewerb</Table.Th>
                  <Table.Th>Matches</Table.Th>
                  <Table.Th>Games</Table.Th>
                  <Table.Th>Winrate (Games)</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {bilanz.map((row) => (
                  <Table.Tr key={row.type}>
                    <Table.Td>{row.label}</Table.Td>
                    <Table.Td>
                      {row.matchesText}
                      {row.unplayedText ? (
                        <Text span size="xs" c="dimmed" ml={6}>
                          ({row.unplayedText})
                        </Text>
                      ) : null}
                    </Table.Td>
                    <Table.Td>{row.gamesText}</Table.Td>
                    <Table.Td>{row.winrateText}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Stack>
      </Paper>

      {/*
       * Creating is open to every member (§12), so the form sits on the page rather than behind an
       * admin route. It defaults to today at 19:00, Bo3: the common scrim is zero edits.
       */}
      <Paper withBorder p="md">
        <Stack gap="sm">
          <Text fw={600}>Neuer Matchday</Text>
          <Group grow align="flex-end" wrap="wrap">
            <TextInput
              label="Gegner"
              placeholder="Anes"
              value={form.opponentName}
              onChange={(event) => update({ opponentName: event.currentTarget.value })}
            />
            <Select
              label="Wettbewerb"
              data={TYPE_CHOICES}
              value={form.type}
              onChange={(value) => value && update({ type: value })}
              allowDeselect={false}
            />
            {form.type === 'other' ? (
              <TextInput
                label="Bezeichnung"
                placeholder="Wiesbadener Cup"
                value={form.typeLabel}
                onChange={(event) => update({ typeLabel: event.currentTarget.value })}
              />
            ) : null}
          </Group>
          <Group grow align="flex-end" wrap="wrap">
            <TextInput
              label="Datum"
              type="date"
              value={form.playDate}
              onChange={(event) => update({ playDate: event.currentTarget.value })}
            />
            <TextInput
              label="Uhrzeit"
              type="time"
              value={form.startTime}
              onChange={(event) => update({ startTime: event.currentTarget.value })}
            />
            <Select
              label="Serie"
              data={BEST_OF_CHOICES.map((value) => ({ value, label: `Bo${value}` }))}
              value={form.bestOf}
              onChange={(value) => value && update({ bestOf: value })}
              allowDeselect={false}
            />
          </Group>
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c={errors.length > 0 ? 'red' : 'dimmed'}>
              {errors.length > 0
                ? errors.join(' ')
                : 'Die Spielzeilen entstehen mit dem Matchday — Ergebnisse trägst du später ein.'}
            </Text>
            <Button
              disabled={!isSubmittable(form) || create.isPending}
              loading={create.isPending}
              onClick={() =>
                create.mutate(toBody(form), {
                  onSuccess: () => setDraft(null),
                })
              }
            >
              Anlegen
            </Button>
          </Group>
          {create.isError ? (
            <Text size="sm" c="red">
              {messageOf(create.error)}
            </Text>
          ) : null}
        </Stack>
      </Paper>

      <Paper withBorder p="md">
        {visible.length === 0 ? (
          <Text size="sm" c="dimmed">
            Keine Matchdays in diesem Zeitraum.
          </Text>
        ) : (
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Datum</Table.Th>
                <Table.Th>Gegner</Table.Th>
                <Table.Th>Wettbewerb</Table.Th>
                <Table.Th>Ergebnis</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visible.map((row) => {
                const badge = outcomeBadge(row.outcome)
                return (
                  <Table.Tr key={row.id}>
                    <Table.Td>
                      {row.playDate} · {formatMinute(row.startMinute)}
                    </Table.Td>
                    <Table.Td>
                      <Text component={Link} to={`/t/${slug}/matches/${row.id}`} size="sm">
                        {row.opponentName ?? '—'}
                      </Text>
                    </Table.Td>
                    <Table.Td>{typeLabel(row.type, row.typeLabel)}</Table.Td>
                    <Table.Td>
                      <Group gap="xs">
                        <Text ff="monospace">{scoreText(row.score)}</Text>
                        <Badge color={badge.color} variant="light" size="sm">
                          {badge.short} · {badge.label}
                        </Badge>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                )
              })}
            </Table.Tbody>
          </Table>
        )}
      </Paper>
    </Stack>
  )
}
