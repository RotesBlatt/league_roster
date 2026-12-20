import { describe, expect, test } from 'bun:test'
import { MOBILE_MEDIA_QUERY } from '../../../src/lib/ui/mobile.ts'

/**
 * The mobile branch is one declared line (ui-rework.md §5.1): every page and the shell read the
 * same query, so nothing can drift into a second breakpoint of its own.
 */
describe('mobile media query', () => {
  test('keys off the md breakpoint declared in theme.ts', () => {
    expect(MOBILE_MEDIA_QUERY).toBe('(max-width: 62em)')
  })
})
