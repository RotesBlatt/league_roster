import { describe, expect, test } from 'bun:test'
import { getLocale, overwriteGetLocale } from '@paraglide/runtime.js'
import { navItems } from '../../../src/lib/ui/nav.ts'

const originalGetLocale = getLocale

/**
 * The header nav and the mobile drawer render from one list (ui-rework.md §5.1): the destinations
 * are data, so the drawer cannot drift from the header. Pure module, no DOM.
 */
describe('navItems', () => {
  test('a member gets the five public tabs, in order', () => {
    expect(navItems('/t/bravo', false).map((item) => item.label)).toEqual([
      'Roster',
      'Planner',
      'Pools',
      'Matches',
      'Stats',
    ])
  })

  test('a captain gets Admin, last', () => {
    const labels = navItems('/t/bravo', true).map((item) => item.label)
    expect(labels).toHaveLength(6)
    expect(labels[5]).toBe('Admin')
  })

  test('every link is built from the base the URL names', () => {
    for (const item of navItems('/t/bravo', true)) {
      expect(item.to.startsWith('/t/bravo/')).toBe(true)
    }
  })

  test('outside a team the base is empty, so links stay team-less', () => {
    expect(navItems('', false)[0]?.to).toBe('/roster')
  })

  test('the labels translate: in de the tabs speak German', () => {
    overwriteGetLocale(() => 'de')
    try {
      expect(navItems('/t/bravo', true).map((item) => item.label)).toEqual([
        'Kader',
        'Planer',
        'Pools',
        'Spiele',
        'Statistiken',
        'Administration',
      ])
    } finally {
      overwriteGetLocale(originalGetLocale)
    }
  })
})
