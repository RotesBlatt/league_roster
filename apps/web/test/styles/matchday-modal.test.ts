import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The new-matchday modal shell (matchday-form-ux.md §2): the dialog is capped to the viewport
 * and only its form body scrolls, so the title stays put and controls' popups stay inside the
 * popup's own area.
 */
const css = readFileSync(
  resolve(import.meta.dir, '../../src/pages/MatchesPage.module.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('matchday modal shell', () => {
  test('the content stacks header and body without scrolling itself', () => {
    const body = ruleBody('.modalContent')
    expect(body).toContain('display: flex')
    expect(body).toContain('flex-direction: column')
    expect(body).toContain('overflow: hidden')
  })

  test('the body is the scrolling region', () => {
    const body = ruleBody('.modalBody')
    expect(body).toContain('flex: 1')
    expect(body).toContain('min-height: 0')
    expect(body).toContain('overflow-y: auto')
  })
})
