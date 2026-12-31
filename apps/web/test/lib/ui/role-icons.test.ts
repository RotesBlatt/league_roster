import { describe, expect, test } from 'bun:test'
import { ROLES } from '@lol/shared'
import { ROLE_LABELS } from '../../../src/lib/labels.ts'
import { ROLE_ICONS, roleIcon } from '../../../src/lib/ui/role-icons.ts'

/**
 * Position glyphs are pure data (ui-rework.md §6.1): every role has an icon and a label, the five
 * files are distinct, and a role outside the union has no glyph so the word renders alone.
 */
describe('role icons', () => {
  test('every role in the shared union has a glyph and its own label', () => {
    for (const role of ROLES) {
      const art = roleIcon(role)
      expect(art).toBeDefined()
      expect(art?.src).toMatch(
        /^https:\/\/raw\.communitydragon\.org\/latest\/.*\/svg\/position-[a-z]+\.svg$/,
      )
      expect(art?.label).toBe(ROLE_LABELS[role])
    }
  })

  test('the five roles map to five distinct glyphs', () => {
    const srcs = ROLES.map((role) => roleIcon(role)?.src)
    expect(new Set(srcs).size).toBe(ROLES.length)
    expect(Object.keys(ROLE_ICONS).sort()).toEqual([...ROLES].sort())
  })

  test('an unknown role falls back to no glyph, never to a broken image', () => {
    expect(roleIcon('COACH')).toBeUndefined()
    expect(roleIcon('')).toBeUndefined()
  })
})
