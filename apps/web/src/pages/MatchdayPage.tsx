import { Navigate, useParams } from 'react-router'

/**
 * The old detail URL (matchdays.md §14). The matchday now lives **above the list** on
 * `/t/<slug>/matches?match=<id>`, so this route only keeps old links working: it forwards, it does
 * not render a second copy of the page.
 */
export function MatchdayPage() {
  const { slug = '', matchId = '' } = useParams()
  return <Navigate to={`/t/${slug}/matches?match=${encodeURIComponent(matchId)}`} replace />
}
