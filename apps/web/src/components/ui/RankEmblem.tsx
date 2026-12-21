import type { Tier } from '@lol/shared'
import { useState } from 'react'
import { TIER_COLORS } from '../../lib/profile/rank.ts'
import { rankEmblemSrc } from '../../lib/ui/rank-emblem.ts'
import styles from './RankEmblem.module.css'

/**
 * The tier crest (ui-rework.md §6.2). The CommunityDragon PNG is a wide banner with the crest in
 * the centre, so the wrapper crops to it instead of shrinking the whole banner into the tag.
 * A missing image becomes a small tier-coloured marker, so a broken asset still reads as "Gold";
 * Master and above are tier-only, never a division.
 */
export function RankEmblem({ tier, size = 20 }: { tier: Tier; size?: number }) {
  const src = rankEmblemSrc(tier)
  const [failed, setFailed] = useState(false)
  if (!src) return null
  if (failed) {
    return (
      <span
        aria-hidden
        data-emblem-fallback={tier}
        style={{
          display: 'inline-block',
          width: size,
          height: size,
          borderRadius: '50%',
          background: `var(--mantine-color-${TIER_COLORS[tier]}-4)`,
        }}
      />
    )
  }

  return (
    <span className={styles.emblem} aria-hidden style={{ width: size, height: size }}>
      <img className={styles.crest} src={src} alt="" onError={() => setFailed(true)} />
    </span>
  )
}
