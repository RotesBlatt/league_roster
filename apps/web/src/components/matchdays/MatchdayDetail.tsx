import {
  buildMultisearchUrl,
  canDeleteMatchday,
  canEditMatchday,
  type MatchdayStatus,
} from '@lol/shared'
import { Button, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core'
import { m } from '@paraglide/messages.js'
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
import type { H2hSummary } from '../../lib/matchdays/h2h.ts'
import { archiveAction } from '../../lib/matchdays/metadata.ts'
import { formatMinute } from '../../lib/planner/availability-grid.ts'
import { currentTeam } from '../../lib/team/route.ts'
import { Tag } from '../ui/Tag.tsx'
import { GamesTable } from './GamesTable.tsx'
import styles from './MatchdayDetail.module.css'
import { MetadataPanel } from './MetadataPanel.tsx'
import { ScoutingPanel } from './ScoutingPanel.tsx'

/**
 * The status tag's word: the lifecycle enum rendered through the catalog, so the tag reads in the
 * member's language instead of showing the raw `scheduled`/`played`/`archived` value. An unknown
 * value still renders something rather than an empty tag.
 */
const STATUS_MESSAGES: Record<string, () => string> = {
  scheduled: () => m.matchday_detail_status_scheduled(),
  played: () => m.matchday_detail_status_played(),
  archived: () => m.matchday_detail_status_archived(),
}

function statusLabel(status: string): string {
  const message = STATUS_MESSAGES[status]
  return message === undefined ? status : message()
}

/**
 * One matchday (matchdays.md §1.1, §14): the sheet as stacked blocks — header, games, scouting,
 * metadata, and the sheet's own actions at the bottom.
 *
 * The manual path is the whole point (§2.1): most scrims and every league game are invisible to
 * Riot, so nothing here is waiting for an import. `riotMatchId` is enrichment, never the source, and
 * there is deliberately no "pending" state that would make a hand-typed matchday look provisional.
 *
 * A component, not a page: the matchday list hosts it beside itself (`?match=<id>`), so the same
 * detail is reachable from every row without a second read path.
 */
export function MatchdayDetail({
  slug,
  matchId,
  h2h,
}: {
  slug: string
  matchId: string
  /** the rivalry against this matchday's opponent, from the whole list — `null` hides the tag */
  h2h?: H2hSummary | null
}) {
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

  // archive and delete are the matchday's own actions (§19 #3): they sit in the actions row at
  // the bottom, gated by the same shared creator-or-captain rule the server enforces (§12)
  const mayDelete = me.data
    ? canDeleteMatchday({
        userId: me.data.id,
        createdBy: matchday.createdBy,
        isCaptain: me.data.role === 'captain',
      })
    : false
  const canEdit = me.data
    ? canEditMatchday({
        userId: me.data.id,
        createdBy: matchday.createdBy,
        isCaptain: me.data.role === 'captain',
        status: matchday.status as MatchdayStatus,
      })
    : false
  const archive = archiveAction(matchday.status)

  return (
    <Stack gap="md">
      {/*
       * The sheet's header as one block (§19 #2): tags on top, the title with the H2H tag beside
       * it, the day and the time as a meta line, and the score box on the right.
       */}
      <Paper withBorder p="md" data-testid="matchday-header" className={styles.header}>
        <div className={styles.headerTop}>
          <div className={styles.headerMain}>
            <div className={styles.tags}>
              <Tag>{typeLabel(matchday.type, matchday.typeLabel)}</Tag>
              <Tag>{m.matchday_detail_best_of({ bestOf: matchday.bestOf })}</Tag>
              <Tag tone={matchday.status === 'archived' ? 'muted' : undefined}>
                {statusLabel(matchday.status)}
              </Tag>
              {matchday.draftUrl ? (
                <a
                  className={styles.draftLink}
                  href={matchday.draftUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {m.matchday_detail_draft_link()}
                </a>
              ) : null}
            </div>

            <div className={styles.titleRow}>
              <Title order={2}>
                {m.matchday_detail_title({
                  team: teamName,
                  opponent: matchday.opponentName ?? m.matchday_detail_unknown_opponent(),
                })}
              </Title>
              {h2h ? (
                <>
                  <Tag tone="info" shape="chip">
                    {m.matchday_detail_h2h_score({ wins: h2h.wins, losses: h2h.losses })}
                  </Tag>
                  <Text size="xs" c="dimmed">
                    {h2h.considered === 1
                      ? m.matchday_detail_h2h_considered_one({ count: h2h.considered })
                      : m.matchday_detail_h2h_considered_other({ count: h2h.considered })}
                  </Text>
                </>
              ) : null}
            </div>

            <div className={styles.metaLine}>
              {`${formatDayLabel(matchday.playDate)} · ${formatMinute(matchday.startMinute)}`}
            </div>
          </div>

          <div className={styles.scoreBox}>
            {matchday.score.played > 0 ? (
              <span className={styles.score}>{scoreText(matchday.score)}</span>
            ) : (
              <span className={styles.scoreTbd}>{m.matchday_detail_tbd()}</span>
            )}
            <Tag tone={badge.tone} shape="chip">
              {badge.label}
            </Tag>
          </div>
        </div>

        {remove.isError ? (
          <Text size="xs" c="red">
            {messageOf(remove.error)}
          </Text>
        ) : null}
      </Paper>

      {/* the series itself */}
      <Paper withBorder p="md">
        <Stack gap="sm">
          <Text fw={600}>{m.matchday_detail_games_heading()}</Text>
          <GamesTable
            games={matchday.games}
            savingId={record.isPending ? (record.variables?.gameId ?? null) : null}
            canEdit={canEdit}
            onSave={(gameId, draft) => record.mutate({ gameId, body: gamePatch(draft) })}
          />
          {record.isError ? (
            <Text size="sm" c="red">
              {messageOf(record.error)}
            </Text>
          ) : null}
        </Stack>
      </Paper>

      {/* the enemy — import, roles, hide (§5, §6) */}
      <ScoutingPanel
        slug={slug}
        matchId={matchId}
        players={matchday.enemyPlayers}
        platform={matchday.platform}
        opponentNote={matchday.opponentNote}
        multisearchUrl={matchday.opponentMultisearchUrl ?? matchday.multisearchUrl}
        teamMultisearchUrl={teamMultisearchUrl}
        canEdit={canEdit}
      />

      {me.data ? (
        <MetadataPanel slug={slug} matchId={matchId} matchday={matchday} me={me.data} />
      ) : null}

      {/*
       * The sheet's own actions at the bottom: they act on the matchday, so they are not buried
       * in the note strip.
       */}
      {mayDelete ? (
        <Group justify="flex-end" gap={6}>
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
                {m.matchday_confirm_delete()}
              </Button>
              <Button size="compact-xs" variant="subtle" onClick={() => setConfirmDelete(false)}>
                {m.matchday_cancel()}
              </Button>
            </>
          ) : (
            <Button
              size="compact-xs"
              variant="subtle"
              color="red"
              onClick={() => setConfirmDelete(true)}
            >
              {m.matchday_delete()}
            </Button>
          )}
        </Group>
      ) : null}
    </Stack>
  )
}
