import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Mobile touch targets (ui-rework.md §11.4): every control is at least 44px on phones. One
 * mobile rule in the global stylesheet raises the floor for custom buttons, Mantine buttons and
 * inputs, listbox options and segmented labels — min-height/min-width override fixed heights and
 * widths without changing desktop density.
 */
const css = readFileSync(resolve(import.meta.dir, '../../src/styles/tokens.css'), 'utf8')
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
const mobile = stripped.match(/@media \(max-width: 62em\) \{([\s\S]*?)\n\}/)?.[1] ?? ''

describe('mobile touch targets', () => {
  test('the mobile rule covers buttons, inputs, options and segmented labels', () => {
    expect(mobile).toContain('button')
    expect(mobile).toContain('[role="option"]')
    expect(mobile).toContain('[role="menuitem"]')
    expect(mobile).toContain('[class*="SegmentedControl-label"]')
    expect(mobile).toContain('input')
  })

  test('controls are at least 44px tall and buttons at least 44px wide', () => {
    expect(mobile).toContain('min-height: 44px')
    expect(mobile).toContain('min-width: 44px')
  })
})
