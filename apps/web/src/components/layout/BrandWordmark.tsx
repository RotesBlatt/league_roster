import { m } from '@paraglide/messages.js'
import styles from './BrandWordmark.module.css'
import { Crest } from './Crest.tsx'

/**
 * The product identity block (ui-rework.md §11.2/§11.3) for pages that have no team shell: the
 * generated crest plus the spaced wordmark. Team pages wear the team name in the command bar.
 */
export function BrandWordmark() {
  return (
    <div className={styles.wordmark}>
      <Crest name={m.app_name()} size={30} />
      <span>{m.app_name()}</span>
    </div>
  )
}
