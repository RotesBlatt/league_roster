import { describe, expect, test } from 'bun:test'
import { likePattern } from '../../src/lib/opponents.ts'

/**
 * The suggestion search matches `q` as a literal substring, so LIKE wildcards in `q` must be
 * escaped — "100%" is a name, not a pattern. The fold (lower + trim) mirrors the create path's
 * `lower(btrim(name))` (§3): a query with different case or padding still matches.
 */
describe('likePattern', () => {
  test('wraps the query in % on both sides', () => {
    expect(likePattern('anes')).toBe('%anes%')
  })

  test('folds case and surrounding whitespace', () => {
    expect(likePattern('  ANEs\t')).toBe('%anes%')
  })

  test('escapes LIKE wildcards so they match literally', () => {
    expect(likePattern('100%')).toBe('%100\\%%')
    expect(likePattern('a_b')).toBe('%a\\_b%')
    expect(likePattern('back\\slash')).toBe('%back\\\\slash%')
  })

  test('an empty query is the match-everything pattern', () => {
    expect(likePattern('')).toBe('%%')
    expect(likePattern('   ')).toBe('%%')
  })
})
