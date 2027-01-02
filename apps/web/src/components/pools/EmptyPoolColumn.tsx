import type { Role } from '@lol/shared'
import { Stack, Text } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { ROLE_LABELS } from '../../lib/labels.ts'
import styles from './EmptyPoolColumn.module.css'

/**
 * A role nobody occupies yet (champion-pools.md §7).
 *
 * It exists so the page always has the same five shapes: an empty column with a role heading says
 * "we have nobody here", while a missing column makes the grid jitter as people join and leaves the
 * reader counting to find out which role is gone. It is deliberately not a `PoolColumn` — there is no
 * name, no owner and no pool to edit, and pretending otherwise would mean a person-shaped object
 * with no person in it.
 */
export function EmptyPoolColumn({ role }: { role: Role | null }) {
  return (
    <div className={styles.empty}>
      <Stack gap={4}>
        <Text fw={500} size="sm" c="dimmed">
          {role ? ROLE_LABELS[role] : m.pools_no_role()}
        </Text>
        <Text size="xs" c="dimmed">
          {m.pools_no_player_yet()}
        </Text>
      </Stack>
    </div>
  )
}
