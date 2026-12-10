import { Badge, Grid, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core'
import { useMatchday, useMe, useRecordGame } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { outcomeBadge, scoreText, typeLabel } from '../../lib/matchdays/archive.ts'
import { gamePatch } from '../../lib/matchdays/game-row.ts'
import { formatMinute } from '../../lib/planner/availability-grid.ts'
import { GamesTable } from './GamesTable.tsx'
import { MetadataPanel } from './MetadataPanel.tsx'
import { ScoutingPanel } from './ScoutingPanel.tsx'

/**
 * One matchday (matchdays.md §1.1, §14): the sheet's two columns — **scouting left, games right**.
 *
 * The manual path is the whole point (§2.1): most scrims and every league game are invisible to
 * Riot, so nothing here is waiting for an import. `riotMatchId` is enrichment, never the source, and
 * there is deliberately no "pending" state that would make a hand-typed matchday look provisional.
 *
 * A component, not a page: the matchday list hosts it above itself (`?match=<id>`), so the same
 * detail is reachable from every row without a second read path.
 */
export function MatchdayDetail({ slug, matchId }: { slug: string; matchId: string }) {
  const detail = useMatchday(slug, matchId)
  const record = useRecordGame(slug, matchId)
  const me = useMe()

  if (detail.isPending) return <Loader size="sm" />
  if (detail.isError) return <Text c="red">{messageOf(detail.error)}</Text>
  const matchday = detail.data?.matchday
  if (!matchday) return null

  const badge = outcomeBadge(matchday.outcome)

  return (
    <Stack gap="lg">
      <Stack gap={2}>
        <Group justify="space-between" align="baseline" wrap="wrap">
          <Title order={2}>{matchday.opponentName ?? 'Gegner unbekannt'}</Title>
          <Group gap="xs">
            <Text ff="monospace">{scoreText(matchday.score)}</Text>
            <Badge color={badge.color} variant="light">
              {badge.label}
            </Badge>
          </Group>
        </Group>
        <Text size="sm" c="dimmed">
          {typeLabel(matchday.type, matchday.typeLabel)} · Bo{matchday.bestOf} · {matchday.playDate}{' '}
          · {formatMinute(matchday.startMinute)} ·{' '}
          {matchday.status === 'archived' ? 'archiviert' : matchday.status}
        </Text>
      </Stack>

      <Grid>
        {/* left: the enemy — import, roles, hide (§5, §6) */}
        <Grid.Col span={{ base: 12, md: 4 }}>
          <ScoutingPanel
            slug={slug}
            matchId={matchId}
            players={matchday.enemyPlayers}
            platform={matchday.platform}
            opponentNote={matchday.opponentNote}
          />
        </Grid.Col>

        {/* right: the series itself */}
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Stack gap="sm">
            <Paper withBorder p="md">
              <Stack gap="md">
                <Text fw={600}>Spiele</Text>
                <GamesTable
                  games={matchday.games}
                  savingId={record.isPending ? (record.variables?.gameId ?? null) : null}
                  onSave={(gameId, draft) => record.mutate({ gameId, body: gamePatch(draft) })}
                />
                {record.isError ? (
                  <Text size="sm" c="red">
                    {messageOf(record.error)}
                  </Text>
                ) : null}
              </Stack>
            </Paper>

            {me.data ? (
              <MetadataPanel slug={slug} matchId={matchId} matchday={matchday} me={me.data} />
            ) : null}
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  )
}
