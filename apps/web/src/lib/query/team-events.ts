import { isTeamEventKind, type TeamEventKind } from '@lol/shared'

/**
 * The SSE connection for one team (realtime.md §12).
 *
 * One EventSource per open tab, subscribed to the active team. Frames are hints: known kinds are
 * coalesced for 150 ms and handed to `onEvents`; unknown or malformed frames are ignored. An `error`
 * closes the source (so the browser does not retry a 401 forever), probes `/api/me`, stops on 401,
 * and otherwise reconnects with capped backoff that resets on a successful open.
 *
 * Everything time- or network-facing is injected so the policy is testable without waiting.
 */

export type TeamEventSource = {
  addEventListener(type: 'open' | 'error' | 'change', listener: (event: Event) => void): void
  close(): void
}

export type TeamEventsScheduler = {
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

export type TeamEventsConnectionOptions = {
  slug: string
  onEvents: (kinds: TeamEventKind[]) => void
  onUnauthorized?: () => void
  createEventSource?: (url: string) => TeamEventSource
  probeSession?: () => Promise<'ok' | 'unauthorized'>
  scheduler?: TeamEventsScheduler
  coalesceMs?: number
  baseBackoffMs?: number
  maxBackoffMs?: number
}

export type TeamEventsConnection = {
  close(): void
}

const DEFAULT_COALESCE_MS = 150
const DEFAULT_BASE_BACKOFF_MS = 1_000
const DEFAULT_MAX_BACKOFF_MS = 30_000

const defaultScheduler: TeamEventsScheduler = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** A 401 means the session is gone; anything else (including a network error) is worth retrying. */
export async function defaultProbeSession(): Promise<'ok' | 'unauthorized'> {
  const response = await fetch('/api/me', { credentials: 'same-origin' })
  return response.status === 401 ? 'unauthorized' : 'ok'
}

export function createTeamEventsConnection(
  options: TeamEventsConnectionOptions,
): TeamEventsConnection {
  const scheduler = options.scheduler ?? defaultScheduler
  const createEventSource =
    options.createEventSource ?? ((url: string) => new EventSource(url) as TeamEventSource)
  const probeSession = options.probeSession ?? defaultProbeSession
  const coalesceMs = options.coalesceMs ?? DEFAULT_COALESCE_MS
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS

  let stopped = false
  let source: TeamEventSource | null = null
  let reconnectHandle: unknown = null
  let flushHandle: unknown = null
  let backoffStep = 0
  const pending = new Set<TeamEventKind>()

  const flush = () => {
    flushHandle = null
    if (stopped || pending.size === 0) return
    const kinds = [...pending]
    pending.clear()
    options.onEvents(kinds)
  }

  const queueKind = (kind: TeamEventKind) => {
    pending.add(kind)
    if (flushHandle === null) {
      flushHandle = scheduler.set(flush, coalesceMs)
    }
  }

  const handleFrame = (event: Event) => {
    const data = (event as MessageEvent).data
    if (typeof data !== 'string') return
    let kind: unknown
    try {
      kind = (JSON.parse(data) as { kind?: unknown }).kind
    } catch {
      return
    }
    if (isTeamEventKind(kind)) queueKind(kind)
  }

  const closeCurrent = () => {
    if (source) {
      source.close()
      source = null
    }
  }

  const stop = () => {
    if (stopped) return
    stopped = true
    closeCurrent()
    if (reconnectHandle !== null) {
      scheduler.clear(reconnectHandle)
      reconnectHandle = null
    }
    if (flushHandle !== null) {
      scheduler.clear(flushHandle)
      flushHandle = null
    }
    pending.clear()
  }

  const handleDisconnect = async () => {
    let outcome: 'ok' | 'unauthorized'
    try {
      outcome = await probeSession()
    } catch {
      outcome = 'ok'
    }
    if (stopped) return

    if (outcome === 'unauthorized') {
      stop()
      options.onUnauthorized?.()
      return
    }

    const delay = Math.min(baseBackoffMs * 2 ** backoffStep, maxBackoffMs)
    backoffStep += 1
    reconnectHandle = scheduler.set(() => {
      reconnectHandle = null
      open()
    }, delay)
  }

  const open = () => {
    if (stopped) return
    const current = createEventSource(`/api/teams/${encodeURIComponent(options.slug)}/events`)
    source = current

    current.addEventListener('open', () => {
      if (source !== current) return
      backoffStep = 0
    })
    current.addEventListener('change', (event) => {
      if (source !== current || stopped) return
      handleFrame(event)
    })
    current.addEventListener('error', () => {
      if (source !== current || stopped) return
      closeCurrent()
      void handleDisconnect()
    })
  }

  open()

  return { close: stop }
}
