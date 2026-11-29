import { describe, expect, test } from 'bun:test'
import {
  formatStand,
  formatWait,
  type RefreshStateView,
  refreshButtonView,
  remainingWait,
} from '../../src/lib/matches/refresh-view.ts'

/**
 * The refresh button's rules (match-history.md §4.6, §9).
 *
 * The server owns the cooldown; this module owns what the button says while it runs. Two failure
 * modes are worth pinning because both look like a bug to a user:
 *
 * - a countdown that **resets on every render or reload** (derived from `now` alone);
 * - a countdown that **freezes** (derived from the server's number alone, never ticked).
 */

const T0 = Date.parse('2026-11-27T12:00:00Z')
const cooling = (retryAfterSeconds: number, lastRefreshAt = new Date(T0).toISOString()) =>
  ({
    refreshable: false,
    lastRefreshAt,
    lastOutcome: 'ok',
    retryAfterSeconds,
  }) satisfies RefreshStateView

describe('formatWait', () => {
  test('minutes once it is a minute or more, seconds below that', () => {
    expect(formatWait(540)).toBe('9 min')
    expect(formatWait(60)).toBe('1 min')
    expect(formatWait(59)).toBe('59s')
  })

  test('rounds up, so "0s" never appears next to a disabled button', () => {
    expect(formatWait(0)).toBe('1s')
    expect(formatWait(0.4)).toBe('1s')
    expect(formatWait(61)).toBe('2 min')
  })
})

describe('formatStand', () => {
  test('a team that never refreshed says so instead of showing a fake date', () => {
    expect(formatStand(null, T0)).toBe('Not refreshed yet')
  })

  test('minutes, then hours, then days', () => {
    expect(formatStand(new Date(T0 - 30_000).toISOString(), T0)).toBe('Updated just now')
    expect(formatStand(new Date(T0 - 12 * 60_000).toISOString(), T0)).toBe('Updated 12 min ago')
    expect(formatStand(new Date(T0 - 90 * 60_000).toISOString(), T0)).toBe('Updated 1 h ago')
    expect(formatStand(new Date(T0 - 50 * 60 * 60_000).toISOString(), T0)).toBe('Updated 2 d ago')
  })

  test('a server clock ahead of ours reads "just now", not a negative number', () => {
    expect(formatStand(new Date(T0 + 5 * 60_000).toISOString(), T0)).toBe('Updated just now')
  })
})

describe('remainingWait', () => {
  test('nothing to wait for when the server says it may run', () => {
    expect(remainingWait({ ...cooling(0), refreshable: true }, T0, T0)).toBe(0)
    expect(remainingWait(undefined, T0, T0)).toBe(0)
  })

  test('it counts down with real time, from the moment the state was read', () => {
    expect(remainingWait(cooling(540), T0, T0)).toBe(540)
    expect(remainingWait(cooling(540), T0, T0 + 60_000)).toBe(480)
    expect(remainingWait(cooling(540), T0, T0 + 500_000)).toBe(40)
  })

  test('it never goes negative once the wait has passed', () => {
    expect(remainingWait(cooling(60), T0, T0 + 10 * 60_000)).toBe(0)
  })
})

describe('refreshButtonView', () => {
  test('an unknown state leaves the button usable — the server is the rule, not the hint', () => {
    expect(refreshButtonView(undefined, T0, T0)).toEqual({
      disabled: false,
      label: 'Refresh now',
      stand: 'Not refreshed yet',
    })
  })

  test('cooling down: disabled, with the wait on the button and the stand beside it', () => {
    expect(refreshButtonView(cooling(540), T0, T0)).toEqual({
      disabled: true,
      label: 'Retry in 9 min',
      stand: 'Updated just now',
    })
  })

  test('the label ticks down as time passes, without asking the server again', () => {
    const view = refreshButtonView(cooling(540), T0, T0 + 60_000)
    expect(view.label).toBe('Retry in 8 min')
  })

  test('when the wait runs out the button becomes usable on its own', () => {
    const state = cooling(540)
    const almost = refreshButtonView(state, T0, T0 + 539_000)
    expect(almost.disabled).toBe(true)

    const done = refreshButtonView(state, T0, T0 + 541_000)
    expect(done).toEqual({ disabled: false, label: 'Refresh now', stand: 'Updated 9 min ago' })
  })
})
