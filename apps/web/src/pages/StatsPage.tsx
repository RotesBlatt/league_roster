import type { ChampionStatDto } from '@lol/api/schema-types'
import { ActionIcon, Box, Group, Loader, Menu, Stack, Table, Text, Title } from '@mantine/core'
import {
  IconChartBar,
  IconChevronRight,
  IconClock,
  IconDotsVertical,
  IconStarFilled,
  IconSwords,
} from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { prefetchPlayerGames, useTeamStats } from '../api/hooks.ts'
import { messageOf } from '../api/result.ts'
import { ChampionLabel } from '../components/champions/ChampionIcon.tsx'
import { PatchStatus } from '../components/champions/PatchStatus.tsx'
import { BackfillPanel } from '../components/matches/BackfillPanel.tsx'
import { PlayerDetail } from '../components/matches/PlayerDetail.tsx'
import { RefreshButton } from '../components/matches/RefreshButton.tsx'
import { TournamentCodesButton } from '../components/matches/TournamentCodesButton.tsx'
import { RoleTag } from '../components/Tags.tsx'
import { DataTable } from '../components/ui/DataTable.tsx'
import { MetricCard } from '../components/ui/MetricCard.tsx'
import {
  formatStatsDate,
  formatWinrate,
  formatWinsLosses,
  topChampions,
} from '../lib/matches/stats-view.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'
import styles from './StatsPage.module.css'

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
      <Group justify="space-between" align="center" wrap="wrap">
        <Group gap="sm" align="center" wrap="wrap">
          <Title order={2}>Stats</Title>
          {/* the chip's line box centres ~2px high against the h2 glyphs */}
          <Box style={{ transform: 'translateY(2px)' }}>
            <PatchStatus />
          </Box>
        </Group>
        {/* both actions are secondary: one overflow trigger, never two competing buttons */}
        <Menu position="bottom-end" width={240} withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" size="lg" aria-label="Stats actions">
              <IconDotsVertical size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <RefreshButton slug={slug} />
            <Menu.Item onClick={() => setCodesOpen(true)}>Tournament codes</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Group>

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
          {players.map((player) => {
            const open = expandedId === player.userId
            return (
              <div
                key={player.userId}
                className={`${styles.card} ${open ? styles.cardOpen : ''}`}
                data-testid={`player-card-${player.userId}`}
                data-selected={open ? 'true' : undefined}
              >
                <button
                  type="button"
                  className={styles.tapTarget}
                  aria-expanded={open}
                  onClick={() => toggle(player.userId)}
                >
                  <div className={styles.cardHead}>
                    <span className={styles.cardName}>{player.displayName}</span>
                    <span className={styles.cardMeta}>
                      {player.role ? <RoleTag role={player.role} /> : null}
                      <span className={styles.cardRate}>{formatWinrate(player.winrate)}</span>
                    </span>
                  </div>
                  <div className={styles.cardFigures}>
                    {player.games} games · {player.wins}W / {player.losses}L
                  </div>
                  <div className={styles.cardChampions}>
                    <ChampionsCell champions={player.champions} />
                  </div>
                </button>
                {open ? (
                  <div className={styles.detail} data-testid={`player-detail-${player.userId}`}>
                    <PlayerDetail slug={slug} player={player} isMobile />
                  </div>
                ) : null}
              </div>
            )
          })}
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
              {players.map((player) => {
                const open = expandedId === player.userId
                return (
                  <Fragment key={player.userId}>
                    <Table.Tr
                      data-testid={`player-row-${player.userId}`}
                      data-selected={open ? 'true' : undefined}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('button, a')) return
                        toggle(player.userId)
                      }}
                    >
                      <Table.Td>
                        {player.role ? (
                          <RoleTag role={player.role} />
                        ) : (
                          <Text size="sm" c="dimmed">
                            unassigned
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <div className={styles.playerCell}>
                          <button
                            type="button"
                            className={styles.toggle}
                            aria-expanded={open}
                            onClick={(event) => {
                              event.stopPropagation()
                              toggle(player.userId)
                            }}
                          >
                            <IconChevronRight size={14} className={styles.chevron} aria-hidden />
                            <span>{player.displayName}</span>
                          </button>
                        </div>
                      </Table.Td>
                      <Table.Td>
                        <div className={styles.rateCell}>
                          <span className={styles.mono}>{formatWinrate(player.winrate)}</span>
                          <div className={styles.rateBar} aria-hidden>
                            <span
                              className={styles.rateFill}
                              style={{ width: `${player.winrate ?? 0}%` }}
                            />
                          </div>
                        </div>
                      </Table.Td>
                      <Table.Td>
                        <span className={styles.mono}>{player.games}</span>
                      </Table.Td>
                      <Table.Td>
                        <span className={styles.mono}>
                          {formatWinsLosses(player.wins, player.losses)}
                        </span>
                      </Table.Td>
                      <Table.Td>
                        <ChampionsCell champions={player.champions} />
                      </Table.Td>
                    </Table.Tr>
                    {open ? (
                      <Table.Tr data-testid={`player-detail-${player.userId}`}>
                        <Table.Td colSpan={6}>
                          <div className={styles.detail}>
                            <PlayerDetail slug={slug} player={player} isMobile={false} />
                          </div>
                        </Table.Td>
                      </Table.Tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </Table.Tbody>
          </Table>
        </DataTable>
      )}
    </Stack>
  )
}

/** Collapsed row cell: the top three champions by games, plus a count of the rest. */
function ChampionsCell({ champions }: { champions: ChampionStatDto[] }) {
  const { top, more } = topChampions(champions, 3)
  if (top.length === 0) return null

  return (
    <span className={styles.championCell}>
      {top.map((champion) => (
        <span key={champion.championId} className={styles.championEntry}>
          <ChampionLabel championId={champion.championId} size={16} />
          <span className={styles.mono}>
            {champion.games}g {formatWinrate(champion.winrate)}
          </span>
        </span>
      ))}
      {more > 0 ? <span className={styles.more}>+{more}</span> : null}
    </span>
  )
}
