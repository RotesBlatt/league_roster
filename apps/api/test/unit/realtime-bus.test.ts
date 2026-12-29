import { describe, expect, test } from 'bun:test'
import { createBus } from '../../src/realtime/bus.ts'

/**
 * The in-process event bus (realtime.md §12). Scoping is by team **and** kind on the server:
 * a subscriber of team A must never hear team B's events, and a `pools` subscriber must not be
 * woken by `match:games`.
 */

describe('createBus', () => {
  test('a subscriber receives the event it asked for', () => {
    const bus = createBus()
    const seen: string[] = []
    bus.subscribe({ teamId: 't1', kind: 'pools' }, (event) => seen.push(event.kind))

    bus.publish({ teamId: 't1', kind: 'pools' })

    expect(seen).toEqual(['pools'])
  })

  test('an event reaches only subscribers of its team', () => {
    const bus = createBus()
    const seen: string[] = []
    bus.subscribe({ teamId: 't1', kind: 'pools' }, () => seen.push('t1'))
    bus.subscribe({ teamId: 't2', kind: 'pools' }, () => seen.push('t2'))

    bus.publish({ teamId: 't2', kind: 'pools' })

    expect(seen).toEqual(['t2'])
  })

  test('an event reaches only subscribers of its kind', () => {
    const bus = createBus()
    const seen: string[] = []
    bus.subscribe({ teamId: 't1', kind: 'pools' }, () => seen.push('pools'))
    bus.subscribe({ teamId: 't1', kind: 'matchdays' }, () => seen.push('matchdays'))

    bus.publish({ teamId: 't1', kind: 'matchdays' })

    expect(seen).toEqual(['matchdays'])
  })

  test('a subscription without a kind receives every kind of that team', () => {
    const bus = createBus()
    const seen: string[] = []
    bus.subscribe({ teamId: 't1' }, (event) => seen.push(event.kind))

    bus.publish({ teamId: 't1', kind: 'pools' })
    bus.publish({ teamId: 't1', kind: 'matchdays' })
    bus.publish({ teamId: 't1', kind: 'match:games' })

    expect(seen).toEqual(['pools', 'matchdays', 'match:games'])
  })

  test('unsubscribing stops delivery and leaves other listeners alone', () => {
    const bus = createBus()
    const seen: string[] = []
    const unsubscribe = bus.subscribe({ teamId: 't1', kind: 'pools' }, () => seen.push('gone'))
    bus.subscribe({ teamId: 't1', kind: 'pools' }, () => seen.push('stays'))

    unsubscribe()
    bus.publish({ teamId: 't1', kind: 'pools' })

    expect(seen).toEqual(['stays'])
  })

  test('unsubscribing twice is harmless', () => {
    const bus = createBus()
    const unsubscribe = bus.subscribe({ teamId: 't1', kind: 'pools' }, () => {})
    unsubscribe()
    expect(() => unsubscribe()).not.toThrow()
  })

  test('subscribing the same listener twice is silently ignored, not registered twice', () => {
    const bus = createBus()
    const seen: string[] = []
    const listener = (event: { kind: string }) => seen.push(event.kind)

    bus.subscribe({ teamId: 't1', kind: 'pools' }, listener)
    const duplicate = bus.subscribe({ teamId: 't1', kind: 'pools' }, listener)

    bus.publish({ teamId: 't1', kind: 'pools' })
    expect(seen).toEqual(['pools'])

    // the ignored duplicate does not own the original registration
    duplicate()
    bus.publish({ teamId: 't1', kind: 'pools' })
    expect(seen).toEqual(['pools', 'pools'])
  })

  test('the same listener on the whole team and on one kind is still one registration', () => {
    const bus = createBus()
    const seen: string[] = []
    const listener = (event: { kind: string }) => seen.push(event.kind)

    bus.subscribe({ teamId: 't1' }, listener)
    bus.subscribe({ teamId: 't1', kind: 'pools' }, listener)

    bus.publish({ teamId: 't1', kind: 'pools' })
    expect(seen).toEqual(['pools'])
  })

  test('publishing with no subscribers is a no-op, not a throw', () => {
    const bus = createBus()
    expect(() => bus.publish({ teamId: 'nobody', kind: 'pools' })).not.toThrow()
  })

  test('a listener that unsubscribes during dispatch does not skip the next listener', () => {
    const bus = createBus()
    const seen: string[] = []
    const unsubscribe = bus.subscribe({ teamId: 't1', kind: 'pools' }, () => {
      seen.push('first')
      unsubscribe()
    })
    bus.subscribe({ teamId: 't1', kind: 'pools' }, () => seen.push('second'))

    bus.publish({ teamId: 't1', kind: 'pools' })

    expect(seen).toEqual(['first', 'second'])
  })
})
