import { Box } from '@mantine/core'
import type { ReactNode } from 'react'
import type { Tone } from '../../lib/ui/tone.ts'
import { TONE_COLORS } from '../../lib/ui/tone.ts'
import styles from './StatusPill.module.css'

/**
 * The console's status pill (ui-rework.md §11.3): a quiet bordered capsule carrying one
 * informational fact behind a glowing dot. The tone comes from lib/ui/tone.ts — the dot wears the
 * tone's colour through `currentColor`, so this file never names a palette hue.
 */
export function StatusPill({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={styles.pill} data-tone={tone}>
      <Box component="span" c={TONE_COLORS[tone]} className={styles.dot} data-dot aria-hidden />
      {children}
    </span>
  )
}
