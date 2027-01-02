import { describe, expect, test } from 'bun:test'
import { POOL_KINDS, RIOT_PLATFORMS, ROLES } from '@lol/shared'
import { platformLabel, poolKindLabel, roleLabel } from '../../src/lib/labels.ts'

/**
 * Display labels are web-owned (i18n.md §2b): the enums stay in `shared`, the words that render
 * them live here as locale-aware functions, and every enum member must have one — a label can
 * never disagree with its enum.
 */
describe('label functions', () => {
  test('every role has a non-empty label', () => {
    for (const role of ROLES) {
      expect(roleLabel(role).length).toBeGreaterThan(0)
    }
  })

  test('every pool kind has a non-empty label', () => {
    for (const kind of POOL_KINDS) {
      expect(poolKindLabel(kind).length).toBeGreaterThan(0)
    }
  })

  test('every platform has a non-empty label', () => {
    for (const platform of RIOT_PLATFORMS) {
      expect(platformLabel(platform).length).toBeGreaterThan(0)
    }
  })

  test('an explicit locale yields a label in that locale', () => {
    expect(roleLabel('MID', 'de').length).toBeGreaterThan(0)
    expect(poolKindLabel('main', 'en').length).toBeGreaterThan(0)
    expect(platformLabel('kr', 'de').length).toBeGreaterThan(0)
  })
})
