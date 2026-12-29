import { isTeamEventKind } from '@lol/shared'

/**
 * Kind → query keys (realtime.md §12). A server hint names a family; the hook turns it into the
 * cache entries to invalidate, and the UI refetches from the API as before.
 *
 * The keys mirror the prefixes in `api/hooks.ts` and carry the active team slug, so an event for
 * one team cannot touch another team's cache entries. Unknown kinds are ignored, which is what
 * keeps a cached SPA safe against a newer API.
 */

type QueryKey = readonly unknown[]

export function queryKeysForEvent(kind: unknown, slug: string): QueryKey[] {
  if (!isTeamEventKind(kind)) return []

  switch (kind) {
    case 'pools':
      return [['pools', slug]]
    case 'matchdays':
      // prefix match also reaches ['matchdays', slug, 'one', id]
      return [['matchdays', slug]]
    case 'match:games':
      return [
        ['stats', slug],
        ['games', slug],
        ['match-backfill', slug],
      ]
    case 'planner':
      // prefix match also reaches ['planner', slug, 'week', startsOn]
      return [['planner', slug]]
    case 'roster':
      return [
        ['roster', slug],
        ['members', slug],
      ]
  }
}
