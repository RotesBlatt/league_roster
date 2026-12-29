import { describe, expect, test } from 'bun:test'
import type { TeamEventKind } from '@lol/shared'
import {
  createTeamEventsConnection,
  defaultProbeSession,
  type TeamEventSource,
  type TeamEventsScheduler,
} from '../../../src/lib/query/team-events.ts'

/**
 * The stream connection (realtime.md §12): one EventSource for the active team, change frames
 * coalesced per kind, 401 stops instead of looping, a network error probes `/api/me` and reconnects
 * with capped backoff, and cleanup closes everything it opened. The scheduler and EventSource are
 * injected so none of this waits on real time.
 */

class FakeEventSource implements TeamEventSource {
  static all: FakeEventSource[] = []
  readonly listeners = new Map<string, ((event: Event) => void)[]>()
  closed = false

  constructor(readonly url: string) {
    FakeEventSource.all.push(this)
  }

  addEventListener(type: string, listener: (event: Event) => void) {
    const bucket = this.listeners.get(type) ?? []
    bucket.push(listener)
    this.listeners.set(type, bucket)
  }

  close() {
    this.closed = true
  }

  emit(type: 'open' | 'error' | 'change', event: Event = new Event(type)) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }

  emitFrame(data: unknown) {
    this.emit('change', {
      data: typeof data === 'string' ? data : JSON.stringify(data),
    } as unknown as Event)
  }
}

function makeScheduler(): TeamEventsScheduler & {
  delays: number[]
  advance(ms: number): void
  pending(): number
} {
  let now = 0
  let nextId = 1
  const tasks = new Map<number, { at: number; fn: () => void }>()
  const delays: number[] = []

  return {
    delays,
    set(fn, ms) {
      const id = nextId++
      delays.push(ms)
      tasks.set(id, { at: now + ms, fn })
      return id
    },
    clear(handle) {
      tasks.delete(handle as number)
    },
    advance(ms) {
      const target = now + ms
      for (;;) {
        let earliest: [number, { at: number; fn: () => void }] | null = null
        for (const entry of tasks) {
          if (entry[1].at > target) continue
          if (!earliest || entry[1].at < earliest[1].at) earliest = entry
        }
        if (!earliest) break
        const [id, task] = earliest
        tasks.delete(id)
        now = task.at
        task.fn()
      }
      now = target
    },
    pending: () => tasks.size,
  }
}

const flush = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

function setup(
  options: { probe?: () => Promise<'ok' | 'unauthorized'>; coalesceMs?: number } = {},
) {
  FakeEventSource.all = []
  const scheduler = makeScheduler()
  const events: TeamEventKind[][] = []
  let probes = 0
  let unauthorized = 0

  const connection = createTeamEventsConnection({
    slug: 'alpha',
    onEvents: (kinds) => events.push(kinds),
    onUnauthorized: () => {
      unauthorized += 1
    },
    createEventSource: (url) => new FakeEventSource(url),
    probeSession: async () => {
      probes += 1
      return options.probe ? options.probe() : 'ok'
    },
    scheduler,
    ...(options.coalesceMs !== undefined ? { coalesceMs: options.coalesceMs } : {}),
  })

  return {
    connection,
    scheduler,
    events,
    probes: () => probes,
    unauthorized: () => unauthorized,
  }
}

describe('createTeamEventsConnection — frames', () => {
  test('opens one EventSource for the active team', () => {
    setup()
    expect(FakeEventSource.all).toHaveLength(1)
    expect(FakeEventSource.all[0]!.url).toBe('/api/teams/alpha/events')
  })

  test('a change frame is forwarded after the coalesce delay', () => {
    const { scheduler, events } = setup()
    FakeEventSource.all[0]!.emitFrame({ kind: 'pools' })

    scheduler.advance(149)
    expect(events).toEqual([])
    scheduler.advance(1)
    expect(events).toEqual([['pools']])
  })

  test('bursts of the same kind coalesce into one delivery, and other kinds ride along', () => {
    const { scheduler, events } = setup()
    const source = FakeEventSource.all[0]!
    source.emitFrame({ kind: 'pools' })
    source.emitFrame({ kind: 'pools' })
    source.emitFrame({ kind: 'match:games' })
    source.emitFrame({ kind: 'match:games' })

    scheduler.advance(150)
    expect(events).toEqual([['pools', 'match:games']])
  })

  test('unknown kinds and malformed frames are ignored', () => {
    const { scheduler, events } = setup()
    const source = FakeEventSource.all[0]!
    source.emitFrame('not json')
    source.emitFrame({ kind: 'roster' })
    source.emitFrame({})

    scheduler.advance(1_000)
    expect(events).toEqual([])
  })
})

describe('createTeamEventsConnection — reconnect', () => {
  test('a network error probes /api/me once and reconnects', async () => {
    const { probes, scheduler } = setup()
    FakeEventSource.all[0]!.emit('error')

    await flush()
    expect(probes()).toBe(1)
    expect(FakeEventSource.all[0]!.closed).toBe(true)
    expect(FakeEventSource.all).toHaveLength(1)
    expect(scheduler.delays).toEqual([1_000])

    scheduler.advance(1_000)
    expect(FakeEventSource.all).toHaveLength(2)
  })

  test('backoff doubles, caps at 30 s, and resets after a successful open', async () => {
    const { scheduler } = setup()
    const expected = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]

    for (const delay of expected) {
      FakeEventSource.all.at(-1)!.emit('error')
      await flush()
      expect(scheduler.delays.at(-1)).toBe(delay)
      scheduler.advance(delay)
    }

    // a successful open resets the backoff
    const reconnected = FakeEventSource.all.at(-1)!
    reconnected.emit('open')
    reconnected.emit('error')
    await flush()
    expect(scheduler.delays.at(-1)).toBe(1_000)
  })

  test('a 401 stops the stream without retrying', async () => {
    const { scheduler, probes, unauthorized } = setup({
      probe: async () => 'unauthorized',
    })
    FakeEventSource.all[0]!.emit('error')

    await flush()
    expect(probes()).toBe(1)
    expect(unauthorized()).toBe(1)
    expect(FakeEventSource.all[0]!.closed).toBe(true)
    expect(scheduler.delays).toEqual([])
    expect(scheduler.pending()).toBe(0)

    scheduler.advance(60_000)
    expect(FakeEventSource.all).toHaveLength(1)
  })

  test('a failing probe is treated like a network problem and retried with backoff', async () => {
    const { scheduler } = setup({
      probe: async () => {
        throw new Error('offline')
      },
    })
    FakeEventSource.all[0]!.emit('error')

    await flush()
    expect(scheduler.delays).toEqual([1_000])
  })
})

describe('createTeamEventsConnection — cleanup', () => {
  test('close() closes the source, cancels pending timers and drops buffered kinds', () => {
    const { connection, scheduler, events } = setup()
    const source = FakeEventSource.all[0]!
    source.emitFrame({ kind: 'pools' })

    connection.close()

    expect(source.closed).toBe(true)
    expect(scheduler.pending()).toBe(0)
    scheduler.advance(1_000)
    expect(events).toEqual([])
  })

  test('close() while a probe is in flight never reconnects', async () => {
    let resolveProbe: (value: 'ok' | 'unauthorized') => void = () => {}
    const { connection, scheduler } = setup({
      probe: () => new Promise((resolve) => (resolveProbe = resolve)),
    })
    FakeEventSource.all[0]!.emit('error')
    await flush()

    connection.close()
    resolveProbe('ok')
    await flush()

    expect(FakeEventSource.all).toHaveLength(1)
    expect(scheduler.delays).toEqual([])
  })

  test('listeners on a replaced source cannot deliver frames', async () => {
    const { scheduler, events } = setup()
    const oldSource = FakeEventSource.all[0]!
    oldSource.emit('error')
    await flush()
    scheduler.advance(1_000)

    oldSource.emitFrame({ kind: 'pools' })
    scheduler.advance(150)
    expect(events).toEqual([])
  })
})

describe('defaultProbeSession', () => {
  test('401 is unauthorized and any other answer is ok', async () => {
    const original = globalThis.fetch
    try {
      globalThis.fetch = (async () =>
        new Response('{}', { status: 401 })) as unknown as typeof fetch
      expect(await defaultProbeSession()).toBe('unauthorized')

      globalThis.fetch = (async () =>
        new Response('{}', { status: 200 })) as unknown as typeof fetch
      expect(await defaultProbeSession()).toBe('ok')
    } finally {
      globalThis.fetch = original
    }
  })
})
