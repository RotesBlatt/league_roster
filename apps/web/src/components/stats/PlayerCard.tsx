import type { PlayerStatsDto } from '@lol/api/schema-types'
import { formatWinrate } from '../../lib/matches/stats-view.ts'
import { useRevealPresence } from '../../lib/ui/use-reveal.ts'
import { PlayerDetail } from '../matches/PlayerDetail.tsx'
import { RoleTag } from '../Tags.tsx'
import { ChampionsCell } from './ChampionsCell.tsx'
import styles from './Stats.module.css'

/** One mobile card; its detail stays mounted for the closing slide-up. */
export function PlayerCard({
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
    <div
      className={`${styles.card} ${open ? styles.cardOpen : ''}`}
      data-testid={`player-card-${player.userId}`}
      data-selected={open ? 'true' : undefined}
    >
      <button type="button" className={styles.tapTarget} aria-expanded={open} onClick={onToggle}>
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
      {present ? (
        <div
          className={styles.detailReveal}
          data-testid={`player-detail-${player.userId}`}
          data-state={closing ? 'closing' : 'open'}
        >
          <PlayerDetail slug={slug} player={player} isMobile />
        </div>
      ) : null}
    </div>
  )
}
