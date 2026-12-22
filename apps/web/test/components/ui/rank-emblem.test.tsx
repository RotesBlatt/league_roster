import { describe, expect, test } from 'bun:test'
import { render } from '@testing-library/react'
import { RankEmblem } from '../../../src/components/ui/RankEmblem.tsx'

/**
 * The crest crop is percentage-based, so the wrapper's box is the only size knob: the size prop
 * lands on the wrapper (and the broken-asset dot) and the crest scales with it.
 */
describe('RankEmblem', () => {
  test('the wrapper carries the size, defaulting to the 20px tag crest', () => {
    const { container, rerender } = render(<RankEmblem tier="GOLD" />)
    const wrapper = container.querySelector('span[aria-hidden]') as HTMLElement | null

    expect(wrapper?.style.width).toBe('20px')
    expect(wrapper?.style.height).toBe('20px')

    rerender(<RankEmblem tier="GOLD" size={32} />)
    expect(wrapper?.style.width).toBe('32px')
    expect(wrapper?.style.height).toBe('32px')
  })
})
