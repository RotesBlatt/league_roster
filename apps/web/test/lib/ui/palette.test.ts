import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DEFAULT_THEME } from '@mantine/core'
import { contrastRatio, PALETTE } from '../../../src/lib/ui/palette.ts'
import { TONE_COLORS, TONES } from '../../../src/lib/ui/tone.ts'
import { theme } from '../../../src/theme.ts'

/**
 * The Hextech Console token table (ui-rework.md §11.2/§11.4): every documented text/surface pair
 * clears its contrast floor, `tokens.css` cannot drift from `palette.ts`, and the tone vocabulary
 * resolves onto palette-anchored theme steps. Pure module, no infra.
 */

/** The §11.4 documented pairs, each verified on both dark surfaces. */
const DOCUMENTED_PAIRS: Array<[keyof typeof PALETTE, keyof typeof PALETTE]> = [
  ['text', 'surface0'],
  ['textSoft', 'surface0'],
  ['textMuted', 'surface0'],
  ['textFaint', 'surface0'],
  ['violetBright', 'surface0'],
  ['cyan', 'surface0'],
  ['gold', 'surface0'],
  ['danger', 'surface0'],
  ['dangerStrong', 'surface0'],
  ['success', 'surface0'],
  ['text', 'surface1'],
  ['textMuted', 'surface1'],
  ['violetBright', 'surface1'],
  ['cyan', 'surface1'],
  ['gold', 'surface1'],
  ['danger', 'surface1'],
  ['dangerStrong', 'surface1'],
  ['success', 'surface1'],
]

describe('contrastRatio', () => {
  test('identical colours are 1:1 and black/white is 21:1', () => {
    expect(contrastRatio('#07080f', '#07080f')).toBeCloseTo(1, 5)
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
  })

  test('the ratio is symmetric', () => {
    expect(contrastRatio('#f4f7fd', '#07080f')).toBeCloseTo(contrastRatio('#07080f', '#f4f7fd'), 5)
  })
})

describe('documented palette pairs (ui-rework.md §11.4)', () => {
  test('every documented text/surface pair clears 4.5:1 on both dark surfaces', () => {
    for (const [fg, bg] of DOCUMENTED_PAIRS) {
      const ratio = contrastRatio(PALETTE[fg], PALETTE[bg])
      expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('white primary text and the crest glyph clear 4.5:1 across the gradient stops', () => {
    const palette = PALETTE as Record<string, string>
    for (const key of ['primaryGradientStart', 'primaryGradientMid', 'primaryGradientEnd']) {
      const stop = palette[key]!
      expect(contrastRatio(PALETTE.text, stop), `primary text on ${key}`).toBeGreaterThanOrEqual(
        4.5,
      )
      expect(contrastRatio('#ffffff', stop), `crest glyph on ${key}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('the primary button and crest paint with the contrast-checked gradient tokens', () => {
    const buttonCss = readFileSync(
      resolve(import.meta.dir, '../../../src/components/ui/Button.module.css'),
      'utf8',
    )
    const crestCss = readFileSync(
      resolve(import.meta.dir, '../../../src/components/layout/Crest.module.css'),
      'utf8',
    )
    for (const css of [buttonCss, crestCss]) {
      expect(css).toContain('var(--primary-gradient-start)')
      expect(css).toContain('var(--primary-gradient-end)')
    }
    expect(buttonCss).toContain('var(--primary-gradient-mid)')
  })

  test('text-faint is the dimmest token and stays readable for micro labels', () => {
    // micro/uppercase labels only (§11.2) — it must not be brighter than muted text
    expect(contrastRatio(PALETTE.textFaint, PALETTE.surface0)).toBeLessThan(
      contrastRatio(PALETTE.textMuted, PALETTE.surface0),
    )
    expect(contrastRatio(PALETTE.textFaint, PALETTE.surface0)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('tokens.css mirrors palette.ts', () => {
  const css = readFileSync(resolve(import.meta.dir, '../../../src/styles/tokens.css'), 'utf8')

  /** `--surface-0: #07080f;` → name/value pairs. */
  const declared = new Map(
    [...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
  )

  /**
   * Compare values, not bytes: Biome reformats CSS (rgba spacing, trailing zeros), and that is
   * formatting, not drift. Numbers compare numerically, hex case-insensitively.
   */
  function canonical(value: string): string {
    const rgba = value.match(/^rgba\((.+)\)$/)
    if (rgba) {
      const [r, g, b, a] = rgba[1]!.split(',').map((n) => Number(n.trim()))
      return `rgba(${r},${g},${b},${a})`
    }
    return value.toLowerCase()
  }

  const KEY_TO_CSS: Array<[keyof typeof PALETTE, string]> = [
    ['surface0', 'surface-0'],
    ['surface1', 'surface-1'],
    ['surface2', 'surface-2'],
    ['surface3', 'surface-3'],
    ['borderSubtle', 'border-subtle'],
    ['border', 'border'],
    ['borderStrong', 'border-strong'],
    ['text', 'text'],
    ['textSoft', 'text-soft'],
    ['textMuted', 'text-muted'],
    ['textFaint', 'text-faint'],
    ['violet', 'violet'],
    ['violetBright', 'violet-bright'],
    ['magenta', 'magenta'],
    ['pink', 'pink'],
    ['cyan', 'cyan'],
    ['gold', 'gold'],
    ['success', 'success'],
    ['danger', 'danger'],
    ['dangerSoft', 'danger-soft'],
    ['dangerStrong', 'danger-strong'],
    ['sideBlue', 'side-blue'],
    ['sideRed', 'side-red'],
    ['primaryGradientStart', 'primary-gradient-start'],
    ['primaryGradientMid', 'primary-gradient-mid'],
    ['primaryGradientEnd', 'primary-gradient-end'],
  ]

  test('every palette slot is declared as a custom property with the same value', () => {
    for (const [key, cssName] of KEY_TO_CSS) {
      expect(canonical(declared.get(cssName) ?? '')).toBe(canonical(PALETTE[key]))
    }
  })

  test('no extra custom properties drift in unannounced', () => {
    // font tokens mirror theme.ts, not PALETTE — announced here so the guard stays honest
    const FONT_TOKENS = ['font-mono']
    for (const name of FONT_TOKENS) expect(declared.has(name)).toBe(true)
    expect(declared.size - FONT_TOKENS.length).toBe(KEY_TO_CSS.length)
  })
})

describe('tone → token map (ui-rework.md §11.5)', () => {
  /** Resolve a Mantine colour path like 'brand.4' against the custom ramps, then Mantine's defaults. */
  function resolveColor(path: string): string | undefined {
    const [name, step] = path.split('.')
    const ramp = theme.colors?.[name ?? ''] ?? DEFAULT_THEME.colors[name ?? '']
    return step === undefined ? undefined : ramp?.[Number(step)]
  }

  test('every coloured tone resolves to a real theme step', () => {
    for (const tone of TONES) {
      const path = TONE_COLORS[tone]
      if (path === undefined) continue
      if (path === 'dimmed') continue
      expect(resolveColor(path)).toBeDefined()
    }
  })

  test('the accent tones anchor on their palette values', () => {
    expect(resolveColor(TONE_COLORS.primary)).toBe(PALETTE.violetBright)
    expect(resolveColor(TONE_COLORS.gold)).toBe(PALETTE.gold)
    expect(resolveColor(TONE_COLORS.info)).toBe(PALETTE.cyan)
  })
})
