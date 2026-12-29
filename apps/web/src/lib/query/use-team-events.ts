import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { queryKeysForEvent } from './realtime-map.ts'
import { createTeamEventsConnection } from './team-events.ts'

/**
 * Keeps the active team's event stream open for the lifetime of the component, turning coalesced
 * kinds into query invalidations. The cache stays the single source the UI reads from; an event
 * only says "refetch this family" (realtime.md §12).
 */
export function useTeamEvents(slug: string, enabled = true) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled || slug.length === 0) return

    const connection = createTeamEventsConnection({
      slug,
      onEvents: (kinds) => {
        for (const kind of kinds) {
          for (const key of queryKeysForEvent(kind, slug)) {
            void queryClient.invalidateQueries({ queryKey: key })
          }
        }
      },
      onUnauthorized: () => {
        // let the existing member gate show the logged-out state; do not retry the stream
        void queryClient.invalidateQueries({ queryKey: ['me'] })
      },
    })

    return () => connection.close()
  }, [slug, enabled, queryClient])
}
