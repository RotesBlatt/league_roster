import { Box } from '@mantine/core'
import type { ReactNode } from 'react'
import type { Tone } from '../../lib/ui/tone.ts'
import { TONE_COLORS } from '../../lib/ui/tone.ts'
import styles from './Tag.module.css'

export const TAG_SHAPES = ['inline', 'chip', 'marker'] as const

export type TagShape = (typeof TAG_SHAPES)[number]

/**
 * One vocabulary for facts that are not buttons (ui-rework.md §4): `shape` says how the fact sits
 * on the page, `tone` says what it means through the single mapping in lib/ui/tone.ts, and an
 * icon is always decorative because the text stays the carrier of the fact.
 */
export function Tag({
  tone = 'neutral',
  shape = 'inline',
  icon,
  title,
  children,
}: {
  tone?: Tone
  shape?: TagShape
  icon?: ReactNode
  title?: string
  children: ReactNode
}) {
  return (
    <Box
      component="span"
      c={TONE_COLORS[tone]}
      className={shape === 'inline' ? styles.tag : `${styles.tag} ${styles[shape]}`}
      title={title}
      data-tone={tone}
      data-shape={shape}
    >
      {icon ? (
        <span className={styles.icon} aria-hidden>
          {icon}
        </span>
      ) : null}
      {children}
    </Box>
  )
}
