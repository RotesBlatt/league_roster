import type { TeamEventKind } from '@lol/shared'

/**
 * The in-process event bus behind the SSE stream (realtime.md §12).
 *
 * A write publishes a hint (`teamId` + kind); subscribers subscribed to that team and kind hear it
 * and the SSE route turns it into a frame. Events are hints, never data — the client refetches from
 * the API, so a dropped event is a stale screen, not lost state.
 *
 * **Single-replica constraint.** This map reaches subscribers in this process only. The deployment
 * is one API container today; running two replicas would silently stop live updates, because a write
 * handled by one process would not reach streams connected to another. If that ever changes, the bus
 * moves to Postgres `LISTEN/NOTIFY` first.
 */

export type TeamEvent = {
  teamId: string
  kind: TeamEventKind
}

export type TeamEventFilter = {
  teamId: string
  /** Omit the kind to subscribe to every kind of the team (the SSE route does this). */
  kind?: TeamEventKind
}

export type TeamEventListener = (event: TeamEvent) => void

export type Bus = {
  publish(event: TeamEvent): void
  /** Subscribes to matching events; returns an unsubscribe function. */
  subscribe(filter: TeamEventFilter, listener: TeamEventListener): () => void
}

const ALL_KINDS = '*'

export function createBus(): Bus {
  const listeners = new Map<string, Map<TeamEventKind | typeof ALL_KINDS, Set<TeamEventListener>>>()

  return {
    publish(event) {
      const byKind = listeners.get(event.teamId)
      if (!byKind) return

      // snapshot both buckets: a listener may unsubscribe during dispatch, and that must not skip
      // the listener after it
      const recipients = [...(byKind.get(ALL_KINDS) ?? []), ...(byKind.get(event.kind) ?? [])]
      for (const listener of recipients) {
        try {
          listener(event)
        } catch {
          // one broken subscriber must not fail the write that published, nor starve the others
        }
      }
    },

    subscribe(filter, listener) {
      // one registration per listener per team: a second subscribe (same kind or wildcard) is
      // ignored silently and yields an unsubscribe that cannot touch the first registration
      const existing = listeners.get(filter.teamId)
      if (existing) {
        for (const set of existing.values()) {
          if (set.has(listener)) return () => {}
        }
      }

      let byKind = listeners.get(filter.teamId)
      if (!byKind) {
        byKind = new Map()
        listeners.set(filter.teamId, byKind)
      }
      const bucket = filter.kind ?? ALL_KINDS
      let set = byKind.get(bucket)
      if (!set) {
        set = new Set()
        byKind.set(bucket, set)
      }
      set.add(listener)

      return () => {
        const current = listeners.get(filter.teamId)?.get(bucket)
        if (!current) return
        current.delete(listener)
        if (current.size === 0) {
          listeners.get(filter.teamId)?.delete(bucket)
          if (listeners.get(filter.teamId)?.size === 0) listeners.delete(filter.teamId)
        }
      }
    },
  }
}
