import { useLocation } from 'react-router'
import { useTeamEvents } from '../lib/query/use-team-events.ts'
import { teamSlugFromPath } from '../lib/team/route.ts'

/**
 * Lives in the app shell and keeps the stream open for the team in the URL. Outside `/t/:slug`
 * there is no team stream to open.
 */
export function TeamEventsProvider() {
  const pathname = useLocation().pathname
  const slug = teamSlugFromPath(pathname)
  useTeamEvents(slug ?? '', slug !== null)
  return null
}
