/**
 * The closed vocabulary of team events (realtime.md §12) — what the SSE stream can tell a client,
 * and what a client may map to query invalidations.
 *
 * Events are hints, never data: a kind names a query family, and the client refetches from the API.
 * Because the list is closed, an event from a newer API that a cached SPA does not know is ignored
 * instead of reaching the invalidation map as a surprise.
 */

export const TEAM_EVENT_KINDS = ['pools', 'matchdays', 'match:games', 'planner', 'roster'] as const

export type TeamEventKind = (typeof TEAM_EVENT_KINDS)[number]

export function isTeamEventKind(value: unknown): value is TeamEventKind {
  return typeof value === 'string' && (TEAM_EVENT_KINDS as readonly string[]).includes(value)
}
