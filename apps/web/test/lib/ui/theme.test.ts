import { describe, expect, test } from 'bun:test'
import { DEFAULT_THEME } from '@mantine/core'
import { PALETTE } from '../../../src/lib/ui/palette.ts'
import { theme } from '../../../src/theme.ts'

/** WCAG relative luminance for a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two opaque colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** A ramp from the theme override, failing the test when the token is missing. */
function ramp(name: string): readonly string[] {
  const value = theme.colors?.[name]
  expect(value).toBeDefined()
  return value ?? []
}

/**
 * The palette is a token table, so it is testable without a browser (ui-rework.md §3):
 * ramps are complete, surfaces are the violet-black pair, and every text/fill pair we rely on
 * meets the contrast floor. [PERSON_NAME]'s own palette is not contrast-checked — ours is.
 */
describe('theme tokens', () => {
  test('breakpoints are declared once, in em, for the shell to read (ui-rework.md §5.1)', () => {
    expect(theme.breakpoints).toEqual({
      xs: '36em',
      sm: '48em',
      md: '62em',
      lg: '75em',
      xl: '88em',
    })
  })

  test('brand leads and the dark fill is step 6', () => {
    expect(theme.primaryColor).toBe('brand')
    expect(theme.primaryShade).toBe(6)
  })

  test('every custom ramp is a complete, distinct 10-step tuple', () => {
    for (const name of ['brand', 'gold', 'info', 'dark']) {
      const steps = ramp(name)
      expect(steps).toHaveLength(10)
      expect(new Set(steps).size).toBe(10)
      for (const step of steps) expect(step).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  test('surfaces are the violet-black pair, not flat grey', () => {
    const dark = ramp('dark')
    expect(dark[7]).toBe('#07080f') // body — surface-0 (§11.2)
    expect(dark[6]).toBe('#0c111d') // raised cards/panels — surface-2 (§11.2)
    expect(dark[6]).not.toBe(dark[7])
  })

  test('cards and papers sit on the raised surface by default', () => {
    for (const component of ['Card', 'Paper'] as const) {
      const defaultProps = theme.components?.[component]?.defaultProps as
        | Record<string, unknown>
        | undefined
      expect(defaultProps?.bg).toBe('dark.6')
    }
  })

  test('body text and dimmed text clear 4.5:1 on the body surface', () => {
    const dark = ramp('dark')
    const body = dark[7] ?? ''
    expect(contrast(dark[0] ?? '', body)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(dark[2] ?? '', body)).toBeGreaterThanOrEqual(4.5)
  })

  test('the primary fill carries white button text above 4.5:1', () => {
    expect(contrast('#ffffff', ramp('brand')[6] ?? '')).toBeGreaterThanOrEqual(4.5)
  })

  test('table headers are §11.2 micro type on the raised surface, rows 13px soft body', () => {
    const styles = theme.components?.Table?.styles as
      | { th?: Record<string, unknown>; td?: Record<string, unknown> }
      | undefined
    expect(styles?.th?.textTransform).toBe('uppercase')
    expect(styles?.th?.fontSize).toBe(10)
    expect(styles?.th?.letterSpacing).toBe('0.14em')
    expect(styles?.th?.color).toBe(PALETTE.textFaint)
    expect(styles?.th?.background).toBe(PALETTE.surface2)
    expect(styles?.td?.fontSize).toBe(13)
    expect(styles?.td?.color).toBe(PALETTE.textSoft)
  })

  test('each accent tone is readable as small text on the body surface', () => {
    const body = ramp('dark')[7] ?? ''
    for (const name of ['brand', 'gold', 'info']) {
      expect(contrast(ramp(name)[4] ?? '', body)).toBeGreaterThanOrEqual(4.5)
    }
    // danger stays [PERSON_NAME] red — a meaning hue, never re-themed (ui-rework.md §3)
    expect(contrast(DEFAULT_THEME.colors.red[4] as string, body)).toBeGreaterThanOrEqual(4.5)
  })
})
