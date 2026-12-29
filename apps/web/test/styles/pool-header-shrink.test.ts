import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Pool column header shrink order: a long player name (and the extra "you" chip on your own
 * column) must truncate inside the card, not push the badge and pick count past the border.
 */
const css = readFileSync(
  resolve(import.meta.dir, '../../src/components/pools/PoolColumn.module.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`(?:^|\\})\\s*\\.${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('pool column header shrink', () => {
  test('the column constrains its single track so the header cannot spill out', () => {
    expect(ruleBody('column')).toContain('grid-template-columns: minmax(0, 1fr)')
  })

  test('the header can shrink below its content width', () => {
    expect(ruleBody('head')).toContain('min-width: 0')
  })

  test('the player name is the shrinking block that ellipsizes', () => {
    const name = ruleBody('playerName')
    expect(name).not.toContain('display: inline-flex')
    expect(name).toContain('display: block')
    expect(name).toContain('min-width: 0')
    expect(name).toContain('text-overflow: ellipsis')
  })
})
