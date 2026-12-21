/**
 * The team crest (§11.7.4): a generated monogram — the first letter of the team name — on the
 * violet→magenta identity gradient. Decorative: the wordmark beside it carries the accessible
 * name, so the crest is `aria-hidden`. The halo is on the strict focal set (§11.1).
 */
import styles from './Crest.module.css'

export function Crest({ name, size = 28 }: { name: string | undefined; size?: number }) {
  const glyph = (name?.trim().charAt(0) || '?').toUpperCase()
  return (
    <span className={styles.crest} style={{ width: size, height: size }} aria-hidden>
      <span className={styles.glyph} style={{ fontSize: size * 0.5 }}>
        {glyph}
      </span>
    </span>
  )
}
