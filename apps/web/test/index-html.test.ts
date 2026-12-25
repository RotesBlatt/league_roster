import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The app is dark-only (ui-rework.md §5.1), so index.html has to declare it before anything
 * hydrates: `color-scheme: dark` keeps the browser's native widgets dark, and the theme colour and
 * the no-flash background match the console's page background instead of a leftover teal/grey.
 * Pure file read, no infra — the same seam as the DataTable CSS test.
 */
const html = readFileSync(resolve(import.meta.dir, '../index.html'), 'utf8')

describe('index.html dark-only chrome', () => {
  test('the colour scheme is dark only, so native widgets never paint light', () => {
    expect(html).toContain('name="color-scheme" content="dark"')
    expect(html).not.toContain('dark light')
  })

  test('the theme colour is the console page background, not a leftover accent', () => {
    // surface0 from lib/ui/palette.ts — the mobile browser bar should match the page
    expect(html).toContain('name="theme-color" content="#07080f"')
    expect(html).not.toContain('#12b886')
  })

  test('the no-flash background is the console page background, not Mantine grey', () => {
    expect(html).toContain('background: #07080f')
    expect(html).not.toContain('#1a1b1e')
  })

  test('the static title names the product, not a placeholder', () => {
    expect(html).toContain('<title>League Roster</title>')
  })
})
