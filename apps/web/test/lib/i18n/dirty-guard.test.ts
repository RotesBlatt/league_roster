import { afterEach, describe, expect, test } from 'bun:test'
import { hasUnsavedWork, resetDirty, setDirty } from '../../../src/lib/i18n/dirty-guard.ts'

/**
 * The dirty guard is the unsaved-work signal the language switcher asks before navigating away
 * (i18n.md §5): editors register their dirty flag under their own owner id, and the guard answers
 * whether *any* of them holds unsaved work.
 */

afterEach(() => resetDirty())

describe('dirty guard', () => {
  test('no registered owner means no unsaved work', () => {
    expect(hasUnsavedWork()).toBe(false)
  })

  test('a dirty owner marks unsaved work', () => {
    setDirty('grid-a', true)
    expect(hasUnsavedWork()).toBe(true)
  })

  test('clearing an owner clears its dirty flag', () => {
    setDirty('grid-a', true)
    setDirty('grid-a', false)
    expect(hasUnsavedWork()).toBe(false)
  })

  test('unsaved work survives while any one owner is still dirty', () => {
    setDirty('grid-a', true)
    setDirty('grid-b', true)
    setDirty('grid-a', false)
    expect(hasUnsavedWork()).toBe(true)
    setDirty('grid-b', false)
    expect(hasUnsavedWork()).toBe(false)
  })

  test('resetDirty clears every owner at once', () => {
    setDirty('grid-a', true)
    setDirty('grid-b', true)
    resetDirty()
    expect(hasUnsavedWork()).toBe(false)
  })
})
