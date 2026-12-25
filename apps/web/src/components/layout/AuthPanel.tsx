import type { ReactNode } from 'react'
import { PAGE_WIDTHS } from '../../lib/ui/page-container.ts'
import { Panel } from '../ui/Panel.tsx'
import styles from './AuthPanel.module.css'
import { Crest } from './Crest.tsx'

/**
 * The centred narrow card the signed-out and first-login pages sit on (ui-rework.md §11.2): a
 * flat Panel with the app's crest + wordmark above the page content. Team pages wear the team
 * identity in the shell; these pages have no team, so they carry the product identity instead.
 */
export function AuthPanel({ children }: { children: ReactNode }) {
  return (
    <div className={styles.center}>
      <Panel className={styles.panel} style={{ maxWidth: PAGE_WIDTHS.narrow, width: '100%' }}>
        <div className={styles.wordmark}>
          <Crest name="League Roster" size={30} />
          <span>League Roster</span>
        </div>
        {children}
      </Panel>
    </div>
  )
}
