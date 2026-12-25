import type { ChampionStatDto } from '@lol/api/schema-types'
import { formatWinrate, topChampions } from '../../lib/matches/stats-view.ts'
import { ChampionLabel } from '../champions/ChampionIcon.tsx'
import styles from './Stats.module.css'

/** Collapsed row cell: the top three champions by games, plus a count of the rest. */
export function ChampionsCell({ champions }: { champions: ChampionStatDto[] }) {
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
