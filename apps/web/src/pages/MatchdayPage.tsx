import { ROLE_LABELS } from '@lol/shared'
import { Badge, Grid, Group, Loader, Paper, Stack, Table, Text, Title } from '@mantine/core'
import { Link, useParams } from 'react-router'
import { useMatchday, useRecordGame } from '../api/hooks.ts'
import { messageOf } from '../api/result.ts'
import { GameRow } from '../components/matchdays/GameRow.tsx'
import { outcomeBadge, scoreText, typeLabel } from '../lib/matchdays/archive.ts'
import { gamePatch } from '../lib/matchdays/game-row.ts'
import { formatMinute } from '../lib/planner/availability-grid.ts'

/**
 * One matchday (matchdays.md §1.1, §14): the sheet's two columns — **scouting left, games right**.
 *
 * The manual path is the whole point (§2.1): most scrims and every league game are invisible to
 * Riot, so nothing on this page is waiting for an import. `riotMatchId` is enrichment, never the
 * source, and there is deliberately no "pending" state to make a hand-typed matchday look provisional.
 *
 * This patch is the read plus the game rows. Assigning enemy roles, pasting a multisearch link,
 * editing the notes and archiving are the next one — they are separate ideas, so they are separate
 * diffs.
 */
export function MatchdayPage() {
  const { slug = '', matchId = '' } = useParams()
  const detail = useMatchday(slug, matchId)
  const record = useRecordGame(slug, matchId)

  if (detail.isPending) return <Loader size="sm" />
  if (detail.isError) return <Text c="red">{messageOf(detail.error)}</Text>
  const matchday = detail.data?.matchday
  if (!matchday) return null

  const badge = outcomeBadge(matchday.outcome)

  return (
    <Stack gap="lg">
      <Stack gap={2}>
        <Text size="xs" c="dimmed">
          <Link to={`/t/${slug}/matches`}>← Matches</Link>
        </Text>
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
        {/* left: the enemy, in §6 order — ROLES, then unassigned, then subs, then coach */}
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Paper withBorder p="md">
            <Stack gap="xs">
              <Text fw={600}>Gegner</Text>
              {matchday.enemyPlayers.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Noch keine Spieler erfasst.
                </Text>
              ) : (
                <Table>
                  <Table.Tbody>
                    {matchday.enemyPlayers.map((player) => (
                      <Table.Tr
                        key={player.id}
                        style={player.ignored ? { opacity: 0.5 } : undefined}
                      >
                        <Table.Td w={64}>
                          <Text size="xs" c="dimmed">
                            {player.position === null ? '—' : ROLE_LABELS[player.position]}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">
                            {player.gameName === null
                              ? 'Coach'
                              : `${player.gameName}#${player.tagLine}`}
                          </Text>
                          {player.kind !== 'player' ? (
                            <Text size="xs" c="dimmed">
                              {player.kind === 'sub' ? 'Sub' : 'Coach'}
                            </Text>
                          ) : null}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              )}

              {matchday.opponentNote ? (
                <Stack gap={0}>
                  <Text size="xs" fw={600}>
                    Zum Gegner
                  </Text>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                    {matchday.opponentNote}
                  </Text>
                </Stack>
              ) : null}
            </Stack>
          </Paper>
        </Grid.Col>

        {/* right: the series itself */}
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Stack gap="sm">
            <Paper withBorder p="md">
              <Stack gap="md">
                <Text fw={600}>Spiele</Text>
                {matchday.games.map((game) => (
                  <GameRow
                    key={game.id}
                    idx={game.idx}
                    game={game}
                    saving={record.isPending && record.variables?.gameId === game.id}
                    onSave={(gameId, draft) => record.mutate({ gameId, body: gamePatch(draft) })}
                  />
                ))}
                {matchday.games.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    Keine Spielzeilen.
                  </Text>
                ) : null}
                {record.isError ? (
                  <Text size="sm" c="red">
                    {messageOf(record.error)}
                  </Text>
                ) : null}
              </Stack>
            </Paper>

            {matchday.note ? (
              <Paper withBorder p="md">
                <Stack gap={0}>
                  <Text size="xs" fw={600}>
                    Notiz zu diesem Tag
                  </Text>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                    {matchday.note}
                  </Text>
                </Stack>
              </Paper>
            ) : null}
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  )
}
