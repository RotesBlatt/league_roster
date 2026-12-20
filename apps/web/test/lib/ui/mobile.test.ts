import { afterEach, describe, expect, test } from 'bun:test'
import { renderHook } from '@testing-library/react'
import { MOBILE_MEDIA_QUERY, useIsMobile } from '../../../src/lib/ui/mobile.ts'

/**
 * The mobile branch is one declared line (ui-rework.md §5.1): every page and the shell read the
 * same query, so nothing can drift into a second breakpoint of its own.
 */
describe('mobile media query', () => {
  test('keys off the md breakpoint declared in theme.ts', () => {
    expect(MOBILE_MEDIA_QUERY).toBe('(max-width: 62em)')
  })
})

describe('useIsMobile', () => {
  const realMatchMedia = window.matchMedia

  afterEach(() => {
    window.matchMedia = realMatchMedia
  })

  const stubMatchMedia = (matches: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  }

  test('is already correct on the first render, not only after an effect', () => {
    stubMatchMedia(true)
    const seen: boolean[] = []
    renderHook(() => {
      const value = useIsMobile()
      seen.push(value)
      return value
    })
    // The first paint must already know it is mobile. Waiting for Mantine's effect to flip it means
    // a dense-then-tall layout flash on real phones (and a render where the wrong branch painted).
    expect(seen[0]).toBe(true)
  })
})
