import { buildMultisearchUrl, canDeleteMatchday } from '@lol/shared'
import {
  Badge,
  Button,
  Divider,
  Grid,
  Group,
  Loader,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import {
  useDeleteMatchday,
  useMatchday,
  useMe,
  useMyTeams,
  useRecordGame,
  useRoster,
  useUpdateMatchday,
} from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { formatDayLabel, outcomeBadge, scoreText, typeLabel } from '../../lib/matchdays/archive.ts'
import { gamePatch } from '../../lib/matchdays/game-row.ts'
import { archiveAction } from '../../lib/matchdays/metadata.ts'
import { formatMinute } from '../../lib/planner/availability-grid.ts'
import { currentTeam } from '../../lib/team/route.ts'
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
  const update = useUpdateMatchday(slug, matchId)
  const remove = useDeleteMatchday(slug)
  const me = useMe()
  const roster = useRoster(slug)
  const teams = useMyTeams().data ?? []
  // the URL names the team; the list carries its display name. Until it arrives, the slug keeps
  // the headline non-empty instead of flashing a bare "vs. X".
  const teamName = currentTeam(teams, slug)?.name ?? slug
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const teamMultisearchUrl = buildMultisearchUrl({
    platform: detail.data?.matchday.platform ?? 'euw1',
    accounts: (roster.data ?? []).map(
      (entry) => entry.account ?? { gameName: null, tagLine: null },
    ),
  })

  if (detail.isPending) return <Loader size="sm" />
  if (detail.isError) return <Text c="red">{messageOf(detail.error)}</Text>
  const matchday = detail.data?.matchday
  if (!matchday) return null

  const badge = outcomeBadge(matchday.outcome)

  // archive and delete are the matchday's own actions (§19 #3): they sit in the header, gated by
  // the same shared creator-or-captain rule the server enforces (§12)
  const mayDelete = me.data
    ? canDeleteMatchday({
        userId: me.data.id,
        createdBy: matchday.createdBy,
        isCaptain: me.data.role === 'captain',
      })
    : false
  const archive = archiveAction(matchday.status)

  return (
    <Stack gap="lg">
      {/*
       * The page's identity as one full-width scoreboard band (§19 #2): "<our team> vs. <opponent>"
       * with the derived score right beside it behind a divider, the day's actions on the far right,
       * and the four facts spread across the full width instead of huddling on the left.
       */}
      <Paper withBorder p="md" data-testid="matchday-header">
        <Stack gap="sm">
          <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
            <Stack gap={4}>
              <Group gap="xs" align="center" wrap="wrap">
                <Badge variant="light">{typeLabel(matchday.type, matchday.typeLabel)}</Badge>
                <Badge color={badge.color} variant="light">
                  {badge.label}
                </Badge>
              </Group>
              <Group gap="md" align="center" wrap="wrap">
                <Title order={2}>
                  {teamName} vs. {matchday.opponentName ?? 'Gegner unbekannt'}
                </Title>
                <Divider orientation="vertical" h={32} />
                <Text ff="monospace" fw={800} fz={32} lh={1}>
                  {scoreText(matchday.score)}
                </Text>
              </Group>
            </Stack>

            <Group gap="md" align="center" wrap="nowrap">
              {mayDelete ? (
                <Group gap={6} wrap="nowrap">
                  <Button
                    size="compact-xs"
                    variant="light"
                    onClick={() => update.mutate({ status: archive.next })}
                  >
                    {archive.label}
                  </Button>
                  {confirmDelete ? (
                    <>
                      <Button
                        size="compact-xs"
                        color="red"
                        loading={remove.isPending}
                        onClick={() =>
                          remove.mutate(matchId, {
                            onSuccess: () => navigate(`/t/${slug}/matches`),
                          })
                        }
                      >
                        Wirklich löschen
                      </Button>
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        onClick={() => setConfirmDelete(false)}
                      >
                        Abbrechen
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      color="red"
                      onClick={() => setConfirmDelete(true)}
                    >
                      Löschen
                    </Button>
                  )}
                </Group>
              ) : null}
            </Group>
          </Group>

          {/*
           * When, how long, and what state — four labelled facts spread evenly across the band,
           * because the day and the time are the two things a member looks for first.
           */}
          <SimpleGrid
            cols={{ base: 2, sm: 4 }}
            spacing="md"
            pt="sm"
            style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
          >
            <Fact label="Datum" value={formatDayLabel(matchday.playDate)} />
            <Fact label="Uhrzeit" value={`${formatMinute(matchday.startMinute)} Uhr`} />
            <Fact label="Serie" value={`Bo${matchday.bestOf}`} />
            <Fact
              label="Status"
              value={matchday.status === 'archived' ? 'archiviert' : matchday.status}
            />
          </SimpleGrid>

          {/* the opponent's and our own multisearch links live in the scouting panel (§5.1) */}

          {remove.isError ? (
            <Text size="xs" c="red">
              {messageOf(remove.error)}
            </Text>
          ) : null}
        </Stack>
      </Paper>

      <Grid>
        {/* left: the enemy — import, roles, hide (§5, §6) */}
        <Grid.Col span={{ base: 12, md: 4 }}>
          <ScoutingPanel
            slug={slug}
            matchId={matchId}
            players={matchday.enemyPlayers}
            platform={matchday.platform}
            opponentNote={matchday.opponentNote}
            multisearchUrl={matchday.opponentMultisearchUrl ?? matchday.multisearchUrl}
            teamMultisearchUrl={teamMultisearchUrl}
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

/** One labelled fact in the header (date, time, series, status). */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <Stack gap={0}>
      <Text size="xs" c="dimmed" tt="uppercase">
        {label}
      </Text>
      <Text size="sm" fw={600}>
        {value}
      </Text>
    </Stack>
  )
}
