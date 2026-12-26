import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Focus visibility (ui-rework.md §11.4): every control draws the same 2px violet-bright ring
 * with a 2px offset. The global rule lives in tokens.css with enough specificity to win over
 * Mantine's own focus styles, so links, tabs, custom controls and Mantine controls cannot drift.
 */
const css = readFileSync(resolve(import.meta.dir, '../../src/styles/tokens.css'), 'utf8')
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')

function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return stripped.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('focus-visible ring', () => {
  test('the global focus rule uses violet-bright with a 2px offset', () => {
    const rule = ruleBody(':root :focus-visible')
    expect(rule).toContain('outline: 2px solid var(--violet-bright)')
    expect(rule).toContain('outline-offset: 2px')
  })

  test('a focused segmented-control input rings its label with the same token', () => {
    const rule = ruleBody(':root input:focus-visible + .mantine-SegmentedControl-label')
    expect(rule).toContain('outline: 2px solid var(--violet-bright)')
    expect(rule).toContain('outline-offset: 2px')
  })
})
