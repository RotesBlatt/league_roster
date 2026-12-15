import { describe, expect, test } from 'bun:test'
import {
  IconAlertTriangle,
  IconCheck,
  IconClock,
  IconRefresh,
  IconStarFilled,
} from '@tabler/icons-react'
import { ICON_KINDS, iconFor } from '../../../src/lib/ui/icons.ts'

/**
 * The icon vocabulary (ui-rework.md §6.4): one table so a glyph is chosen once, and facts that
 * mean the same thing cannot drift into different icons.
 */
describe('iconFor', () => {
  test('every fact in the vocabulary resolves to a component', () => {
    for (const kind of ICON_KINDS) {
      expect(iconFor(kind)).toBeDefined()
    }
  })

  test('saved and verified share the check; unverified warns; main is a star', () => {
    expect(iconFor('saved')).toBe(IconCheck)
    expect(iconFor('verified')).toBe(IconCheck)
    expect(iconFor('unverified')).toBe(IconAlertTriangle)
    expect(iconFor('main')).toBe(IconStarFilled)
  })

  test('patch freshness has two different glyphs: current is a clock, stale is a refresh', () => {
    expect(iconFor('patch-current')).toBe(IconClock)
    expect(iconFor('patch-stale')).toBe(IconRefresh)
    expect(iconFor('patch-current')).not.toBe(iconFor('patch-stale'))
  })
})
