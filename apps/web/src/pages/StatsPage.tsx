import { Loader, Menu, Stack, Table, Text } from '@mantine/core'
import { IconChartBar, IconClock, IconStarFilled, IconSwords } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { prefetchPlayerGames, useTeamStats } from '../api/hooks.ts'
import { messageOf } from '../api/result.ts'
import { PatchStatus } from '../components/champions/PatchStatus.tsx'
import { BackfillPanel } from '../components/matches/BackfillPanel.tsx'
import { RefreshButton } from '../components/matches/RefreshButton.tsx'
import { TournamentCodesButton } from '../components/matches/TournamentCodesButton.tsx'
import { PlayerCard } from '../components/stats/PlayerCard.tsx'
import { PlayerRow } from '../components/stats/PlayerRow.tsx'
import styles from '../components/stats/Stats.module.css'
import { DataTable } from '../components/ui/DataTable.tsx'
import { MetricCard } from '../components/ui/MetricCard.tsx'
import { OverflowMenu } from '../components/ui/OverflowMenu.tsx'
import { PageHeader } from '../components/ui/PageHeader.tsx'
import { formatStatsDate, formatWinrate, formatWinsLosses } from '../lib/matches/stats-view.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'

/**
 * The team's season at a glance (match-history.md §9, ui-rework.md §11.3 slice 8): a metric strip
 * over a player table, each row expanding into that player's champions. Below `md` the table is
 * replaced by compact cards with the same tap-to-expand.
 *
 * **No scope selector.** All games count — SoloQ, Flex, Ranked 5v5, scrims and tournaments together —
 * because that is the product decision: this page answers "how is *this person* doing".
 *
 * Player rows follow the roster order the API returns (role first), so the page does not reshuffle
 * when someone plays a game.
 */
export function StatsPage() {
  const { slug = '' } = useParams()
  const stats = useTeamStats(slug)
  const [codesOpen, setCodesOpen] = useState(false)
  // accordion: one row expanded at a time, so only one player's detail is on screen
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()
  const playerList = stats.data?.players

  // warm every player's first log page once the stats arrive: expanding a row then renders from
  // cache instead of making the click wait on a request (mobile has no hover to prefetch on)
  useEffect(() => {
    for (const player of playerList ?? []) {
      prefetchPlayerGames(queryClient, slug, player.userId)
    }
  }, [queryClient, slug, playerList])

  if (stats.isPending) return <Loader size="sm" />
  if (stats.isError) return <Text c="red">{messageOf(stats.error)}</Text>

  const players = stats.data?.players ?? []
  const games = players.reduce((sum, player) => sum + player.games, 0)
  const wins = players.reduce((sum, player) => sum + player.wins, 0)
  const lastPlayed = players
    .map((player) => player.lastPlayedAt)
    .filter((value): value is string => value !== null)
    .sort((a, b) => a.localeCompare(b))
    .at(-1)

  const toggle = (userId: string) =>
    setExpandedId((current) => (current === userId ? null : userId))

  return (
    <Stack gap="lg">
      <PageHeader
        title="Stats"
        accessory={<PatchStatus />}
        actions={
          /* both actions are secondary: one overflow trigger, never two competing buttons */
          <OverflowMenu label="Stats actions" width={240}>
            <RefreshButton slug={slug} />
            <Menu.Item onClick={() => setCodesOpen(true)}>Tournament codes</Menu.Item>
          </OverflowMenu>
        }
      />

      {/*
       * A new team's table is empty, and this is the only way to fill it with the past (§4.5). It
       * renders nothing for a member on a team whose history is already loaded, so it is not a
       * permanent row — the panel decides that, not this page.
       */}
      <BackfillPanel slug={slug} />

      {/* the dialog lives outside the menu: a portal inside the dropdown dies when the menu closes */}
      <TournamentCodesButton slug={slug} opened={codesOpen} onClose={() => setCodesOpen(false)} />

      <div className={styles.metrics} data-testid="metric-strip">
        <MetricCard
          icon={<IconSwords size={15} />}
          label="Games"
          value={String(games)}
          meta="across all queues"
        />
        <MetricCard
          accent="gold"
          icon={<IconStarFilled size={14} />}
          label="Winrate"
          value={formatWinrate(games === 0 ? null : Math.round((wins / games) * 100))}
          meta={`${wins} W · ${games - wins} L`}
        />
        <MetricCard
          accent="cyan"
          icon={<IconChartBar size={15} />}
          label="W / L"
          value={formatWinsLosses(wins, games - wins)}
        />
        <MetricCard
          icon={<IconClock size={15} />}
          label="Last played"
          value={formatStatsDate(lastPlayed)}
          meta="most recent game"
        />
      </div>

      {players.length === 0 ? (
        <Text c="dimmed">No members yet.</Text>
      ) : isMobile ? (
        <div className={styles.cardList}>
          {players.map((player) => (
            <PlayerCard
              key={player.userId}
              slug={slug}
              player={player}
              open={expandedId === player.userId}
              onToggle={() => toggle(player.userId)}
            />
          ))}
        </div>
      ) : (
        <DataTable className={styles.shell}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Role</Table.Th>
                <Table.Th>Player</Table.Th>
                <Table.Th>Winrate</Table.Th>
                <Table.Th>Games</Table.Th>
                <Table.Th>W / L</Table.Th>
                <Table.Th>Top champions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {players.map((player) => (
                <PlayerRow
                  key={player.userId}
                  slug={slug}
                  player={player}
                  open={expandedId === player.userId}
                  onToggle={() => toggle(player.userId)}
                />
              ))}
            </Table.Tbody>
          </Table>
        </DataTable>
      )}
    </Stack>
  )
}
