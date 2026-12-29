import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { TeamEventsProvider } from '../../src/components/TeamEventsProvider.tsx'

/**
 * The provider owns the stream for the team in the URL (realtime.md §12): it opens on team pages,
 * stays closed outside `/t/:slug`, and follows the slug across navigation.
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
}

const originalEventSource = globalThis.EventSource

function TeamLayout() {
  return (
    <>
      <TeamEventsProvider />
      <Outlet />
    </>
  )
}

function renderAt(pathname: string, initialEntries = [pathname]) {
  FakeEventSource.all = []
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource
  const client = new QueryClient()
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/t/:slug" element={<TeamLayout />}>
            <Route path="roster" element={<Link to="/t/beta/stats">switch team</Link>} />
            <Route path="stats" element={<div>stats</div>} />
          </Route>
          <Route path="/new-team" element={<TeamLayout />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  FakeEventSource.all = []
})

afterEach(() => {
  globalThis.EventSource = originalEventSource
})

describe('TeamEventsProvider', () => {
  test('opens the stream for the slug in the team URL', () => {
    renderAt('/t/alpha/roster')
    expect(FakeEventSource.all).toHaveLength(1)
    expect(FakeEventSource.all[0]!.url).toBe('/api/teams/alpha/events')
  })

  test('opens no stream outside a team page', () => {
    renderAt('/new-team')
    expect(FakeEventSource.all).toHaveLength(0)
  })

  test('closes the old stream and opens the new one when the team changes', () => {
    renderAt('/t/alpha/roster')
    const oldSource = FakeEventSource.all[0]!

    fireEvent.click(screen.getByRole('link', { name: 'switch team' }))

    expect(oldSource.closed).toBe(true)
    expect(FakeEventSource.all).toHaveLength(2)
    expect(FakeEventSource.all[1]!.url).toBe('/api/teams/beta/events')
  })
})
