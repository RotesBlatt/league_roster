import { describe, expect, test } from 'bun:test'
import { POOL_KINDS, ROLES } from '@lol/shared'
import { POOL_KIND_LABELS, ROLE_LABELS } from '../../src/lib/labels.ts'

/**
 * Display labels are web-owned (i18n.md §2b): the enums stay in `shared`, the words that render
 * them live here, and every enum member must have one — a label can never disagree with its enum.
 */
describe('label maps', () => {
  test('every role has a non-empty label', () => {
    for (const role of ROLES) {
      expect(ROLE_LABELS[role].length).toBeGreaterThan(0)
    }
  })

  test('every pool kind has a non-empty label', () => {
    for (const kind of POOL_KINDS) {
      expect(POOL_KIND_LABELS[kind].length).toBeGreaterThan(0)
    }
  })

  test('the wip list is called Learning on screen', () => {
    expect(POOL_KIND_LABELS.wip).toBe('Learning')
  })
})
