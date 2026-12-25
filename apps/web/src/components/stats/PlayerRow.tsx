import type { PlayerStatsDto } from '@lol/api/schema-types'
import { Table, Text } from '@mantine/core'
import { IconChevronRight } from '@tabler/icons-react'
import { Fragment } from 'react'
import { formatWinrate, formatWinsLosses } from '../../lib/matches/stats-view.ts'
import { useRevealPresence } from '../../lib/ui/use-reveal.ts'
import { PlayerDetail } from '../matches/PlayerDetail.tsx'
import { RoleTag } from '../Tags.tsx'
import { ChampionsCell } from './ChampionsCell.tsx'
import styles from './Stats.module.css'

/** One desktop row; its detail stays mounted for the closing slide-up. */
export function PlayerRow({
  slug,
  player,
  open,
  onToggle,
}: {
  slug: string
  player: PlayerStatsDto
  open: boolean
  onToggle: () => void
}) {
  const { present, closing } = useRevealPresence(open)

  return (
    <Fragment>
      <Table.Tr
        data-testid={`player-row-${player.userId}`}
        data-selected={open ? 'true' : undefined}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button, a')) return
          onToggle()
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
                onToggle()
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
              <span className={styles.rateFill} style={{ width: `${player.winrate ?? 0}%` }} />
            </div>
          </div>
        </Table.Td>
        <Table.Td>
          <span className={styles.mono}>{player.games}</span>
        </Table.Td>
        <Table.Td>
          <span className={styles.mono}>{formatWinsLosses(player.wins, player.losses)}</span>
        </Table.Td>
        <Table.Td>
          <ChampionsCell champions={player.champions} />
        </Table.Td>
      </Table.Tr>
      {present ? (
        <Table.Tr>
          <Table.Td colSpan={6}>
            <div
              className={styles.detailReveal}
              data-testid={`player-detail-${player.userId}`}
              data-state={closing ? 'closing' : 'open'}
            >
              <PlayerDetail slug={slug} player={player} isMobile={false} />
            </div>
          </Table.Td>
        </Table.Tr>
      ) : null}
    </Fragment>
  )
}
