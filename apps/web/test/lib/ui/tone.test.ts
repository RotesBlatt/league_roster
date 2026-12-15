import { describe, expect, test } from 'bun:test'
import { TONE_COLORS, TONES } from '../../../src/lib/ui/tone.ts'

/**
 * A tone is what a thing *means*, never which tuple it wears (ui-rework.md §4). These tests pin
 * the one mapping table so a call site cannot reach for 'grape' or let danger drift off red.
 */
describe('tone colours', () => {
  test('every tone has a mapping — neutral is the only one without a colour', () => {
    for (const tone of TONES) {
      if (tone === 'neutral') expect(TONE_COLORS[tone]).toBeUndefined()
      else expect(TONE_COLORS[tone]).toBeTruthy()
    }
  })

  test('each tone points at its own family, so meaning hues cannot swap places', () => {
    expect(TONE_COLORS.primary).toBe('brand.4')
    expect(TONE_COLORS.gold).toBe('gold.4')
    expect(TONE_COLORS.info).toBe('info.4')
    expect(TONE_COLORS.danger).toBe('red.4')
    expect(TONE_COLORS.muted).toBe('dimmed')
    expect(TONE_COLORS.success).toBe('green.4')
    expect(TONE_COLORS.neutral).toBeUndefined()
  })

  test('danger never aliases the primary family', () => {
    expect(TONE_COLORS.danger).not.toBe(TONE_COLORS.primary)
  })

  test('success is a positive state, distinct from danger and the brand', () => {
    expect(TONE_COLORS.success).not.toBe(TONE_COLORS.danger)
    expect(TONE_COLORS.success).not.toBe(TONE_COLORS.primary)
  })
})
