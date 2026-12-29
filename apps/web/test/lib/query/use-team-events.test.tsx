import { afterEach, describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useTeamEvents } from '../../../src/lib/query/use-team-events.ts'

/**
 * The hook glue: it owns the connection for the mounted slug, unmount closes it, and a frame
 * invalidates only the matching team's query keys.
 */

class FakeEventSource {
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

  emitChange(data: unknown) {
    const event = { data: JSON.stringify(data) } as unknown as Event
    for (const listener of this.listeners.get('change') ?? []) listener(event)
  }
}

const originalEventSource = globalThis.EventSource

function setup(slug: string) {
  FakeEventSource.all = []
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource
  const client = new QueryClient()
  client.setQueryData(['pools', 'alpha'], { people: [] })
  client.setQueryData(['pools', 'beta'], { people: [] })

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const rendered = renderHook(() => useTeamEvents(slug), { wrapper })
  return { client, ...rendered }
}

afterEach(() => {
  globalThis.EventSource = originalEventSource
})

describe('useTeamEvents', () => {
  test('opens the stream for the slug and closes it on unmount', () => {
    const { unmount } = setup('alpha')
    expect(FakeEventSource.all).toHaveLength(1)
    expect(FakeEventSource.all[0]!.url).toBe('/api/teams/alpha/events')

    unmount()
    expect(FakeEventSource.all[0]!.closed).toBe(true)
  })

  test('a pools frame invalidates only the active team’s pools query', async () => {
    const { client } = setup('alpha')
    FakeEventSource.all[0]!.emitChange({ kind: 'pools' })

    await new Promise((resolve) => setTimeout(resolve, 200))

    expect(client.getQueryState(['pools', 'alpha'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['pools', 'beta'])?.isInvalidated).toBe(false)
  })

  test('changing the team closes the old stream and opens the new one', () => {
    const client = new QueryClient()
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource
    FakeEventSource.all = []
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )

    const { rerender } = renderHook(({ slug }) => useTeamEvents(slug), {
      wrapper,
      initialProps: { slug: 'alpha' },
    })
    rerender({ slug: 'beta' })

    expect(FakeEventSource.all).toHaveLength(2)
    expect(FakeEventSource.all[0]!.closed).toBe(true)
    expect(FakeEventSource.all[1]!.url).toBe('/api/teams/beta/events')
    expect(FakeEventSource.all[1]!.closed).toBe(false)
  })
})
