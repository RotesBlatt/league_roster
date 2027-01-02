import { describe, expect, test } from 'bun:test'
import { m } from '../../../paraglide/messages.js'

/**
 * The generated message API resolves under `bun test` with no Vite and no browser: the strategy
 * stack falls through to the base locale, so a pure module can call `m.*` directly (i18n.md §4
 * rule 2). This test is the seam's proof — it fails until codegen has run.
 */
describe('generated messages', () => {
  test('resolve to the English base text', () => {
    expect(m.matchday_page_title() as string).toBe('Matches')
    expect(m.matchday_type_prime_league() as string).toBe('Prime League')
  })

  test('interpolate parameters', () => {
    expect(m.matchday_window_last_days({ days: 90 }) as string).toBe('Last 90 days')
  })
})
