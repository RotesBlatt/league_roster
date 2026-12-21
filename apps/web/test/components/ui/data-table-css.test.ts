import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The selected-row violet wash must hang on the `tr`, not on each `td`: a gradient on the cells
 * restarts the fade in every column, which reads as one fade per cell instead of one across the
 * row. Pure CSS read, no infra.
 */
const css = readFileSync(
  resolve(import.meta.dir, '../../../src/components/ui/DataTable.module.css'),
  'utf8',
)

describe('DataTable selected row wash', () => {
  test('the gradient rule targets the row, so the fade runs once across the full width', () => {
    const washes = [...css.matchAll(/([^{}]+)\{([^}]+)\}/g)]
      .map(([, selector = '', body = '']) => ({
        selector: selector.trim().replaceAll(':global(', '').replace(/\)$/, ''),
        body,
      }))
      .filter(
        ({ selector, body }) =>
          selector.includes('data-selected') && body.includes('linear-gradient'),
      )

    expect(washes.length).toBeGreaterThan(0)
    for (const { selector } of washes) {
      expect(selector.endsWith('tr[data-selected="true"]')).toBe(true)
    }
  })
})
