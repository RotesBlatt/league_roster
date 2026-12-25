import type { MatchGameDto, PlayerStatsDto } from '@lol/api/schema-types'
import { Button, Group, Loader, Table, Text } from '@mantine/core'
import { IconPlus } from '@tabler/icons-react'
import { useState } from 'react'
import { usePlayerGames } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { kindLabel, resultText, resultTone } from '../../lib/matches/games-view.ts'
import { formatStatsDate, gameLine } from '../../lib/matches/stats-view.ts'
import { ChampionLabel } from '../champions/ChampionIcon.tsx'
import { Button as UiButton } from '../ui/Button.tsx'
import { SectionLabel } from '../ui/SectionLabel.tsx'
import { Tag } from '../ui/Tag.tsx'
import { ChampionStatsTable } from './ChampionStatsTable.tsx'
import { GameLogRow } from './GameLogRow.tsx'
import { LaneCellView } from './LaneCell.tsx'
import { ManualMatchForm } from './ManualMatchForm.tsx'
import { NOTE_COLUMN_WIDTH, NoteCell } from './NoteCell.tsx'
import styles from './PlayerDetail.module.css'

/**
 * What opens inside a player's row on the Stats page (ui-rework.md §11.6 slice 8): the full
 * champion table and **that player's** game log, newest first, plus the way to enter a scrim Riot
 * cannot see. Below `md` the game log is compact stacked rows, not a sideways-scrolling table.
 */
export function PlayerDetail({
  slug,
  player,
  isMobile,
}: {
  slug: string
  player: PlayerStatsDto
  isMobile: boolean
}) {
  const games = usePlayerGames(slug, player.userId)
  const [formOpen, setFormOpen] = useState(false)
  const [visiblePages, setVisiblePages] = useState(1)
  const pages = games.data?.pages ?? []
  const rows = pages.slice(0, visiblePages).flatMap((page) => page.games)
  const hasHiddenPages = pages.length > visiblePages
  const canLoadMore = hasHiddenPages || games.hasNextPage

  const loadMore = () => {
    if (hasHiddenPages) {
      setVisiblePages((current) => current + 1)
      return
    }
    void games.fetchNextPage().then((result) => {
      if (result.data) setVisiblePages((current) => current + 1)
    })
  }

  return (
    <div className={styles.detail}>
      <ChampionStatsTable champions={player.champions} />

      <div className={styles.logHead}>
        <SectionLabel>Game log · newest first</SectionLabel>
        {/* the games Riot cannot see: a scrim entered by hand, in the same list as the rest */}
        <UiButton variant="ghost" onClick={() => setFormOpen(true)}>
          <IconPlus size={14} /> Enter a game
        </UiButton>
      </div>

      {games.isPending ? <Loader size="xs" /> : null}
      {games.isError ? (
        <Text c="red" size="sm">
          {messageOf(games.error)}
        </Text>
      ) : null}
      {!games.isPending && rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          No games yet. The sync runs hourly; a scrim can be entered by hand.
        </Text>
      ) : null}

      {rows.length > 0 && isMobile ? (
        <div className={styles.logList}>
          {rows.map((game) => (
            <CompactLogRow
              key={`${game.matchId}:${game.championId ?? 'x'}`}
              slug={slug}
              game={game}
            />
          ))}
        </div>
      ) : null}

      {rows.length > 0 && !isMobile ? (
        <Table.ScrollContainer minWidth={620}>
          <Table fz="sm" verticalSpacing={4} highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Date</Table.Th>
                <Table.Th>Type</Table.Th>
                <Table.Th>Champion</Table.Th>
                <Table.Th>W/L</Table.Th>
                <Table.Th>Stats</Table.Th>
                <Table.Th>Opponent</Table.Th>
                <Table.Th>Account</Table.Th>
                <Table.Th w={NOTE_COLUMN_WIDTH}>Note</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((game) => (
                <GameLogRow
                  key={`${game.matchId}:${game.championId ?? 'x'}`}
                  slug={slug}
                  game={game}
                />
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      ) : null}

      {canLoadMore || visiblePages > 1 ? (
        <Group gap="xs" mt="xs">
          {canLoadMore ? (
            <Button
              size="xs"
              variant="subtle"
              loading={games.isFetchingNextPage}
              onClick={loadMore}
            >
              Load more
            </Button>
          ) : null}
          {visiblePages > 1 ? (
            <Button size="xs" variant="subtle" onClick={() => setVisiblePages(1)}>
              Show less
            </Button>
          ) : null}
        </Group>
      ) : null}

      <ManualMatchForm opened={formOpen} onClose={() => setFormOpen(false)} slug={slug} />
    </div>
  )
}

/** One game of the mobile log: date, result, champion; then stats, opponent and the note. */
function CompactLogRow({ slug, game }: { slug: string; game: MatchGameDto }) {
  return (
    <div className={styles.logRow}>
      <Group gap={8} wrap="wrap" align="center">
        <span className={styles.logDate}>{formatStatsDate(game.gameStartAt)}</span>
        <Text component="span" c={resultTone(game.win)} inherit>
          {resultText(game.win)}
        </Text>
        {game.championId === null ? (
          <Text component="span" size="sm">
            –
          </Text>
        ) : (
          <ChampionLabel championId={game.championId} size={18} />
        )}
        <Tag>{kindLabel(game.kind)}</Tag>
      </Group>
      <div className={styles.logMeta}>
        <span>{gameLine(game)}</span>
        <span className={styles.logOpponent}>
          vs <LaneCellView lane={game.lane.laneOpponent} size={16} withName />
        </span>
      </div>
      <div className={styles.logNote}>
        <NoteCell slug={slug} matchId={game.matchId} note={game.note} />
      </div>
    </div>
  )
}
