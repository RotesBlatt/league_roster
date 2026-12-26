import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Bands align across columns structurally, not by a guessed pixel height: the board is one grid
 * with a shared row per column head, band, divider and age line, and every column subgrids onto
 * those rows. Content of any height grows its own shared row for all columns at once.
 * Pure CSS read, no infra.
 */
const columnCss = readFileSync(
  resolve(import.meta.dir, '../../../src/components/pools/PoolColumn.module.css'),
  'utf8',
)
const emptyCss = readFileSync(
  resolve(import.meta.dir, '../../../src/components/pools/EmptyPoolColumn.module.css'),
  'utf8',
)
const pageCss = readFileSync(
  resolve(import.meta.dir, '../../../src/pages/PoolsPage.module.css'),
  'utf8',
)

const ruleBody = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const match = stripped.match(new RegExp(`(?:^|\\})\\s*\\.${escaped}\\s*\\{([^}]*)\\}`))
  return match?.[1] ?? ''
}

const declarations = (body: string): string =>
  body
    .split(';')
    .map((line) =>
      line
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('; ')

describe('pool board alignment', () => {
  test('the board is one grid with explicit shared rows and responsive columns', () => {
    const board = declarations(ruleBody(pageCss, 'board'))
    expect(board).toContain('display: grid')
    expect(board).toContain('grid-template-rows: repeat(var(--pool-row-count')
    // columns are declared at the Mantine breakpoints: 1 / 2 / 3 / 5
    expect(pageCss).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))')
    expect(pageCss).toContain('grid-template-columns: repeat(3, minmax(0, 1fr))')
    expect(pageCss).toContain('grid-template-columns: repeat(5, minmax(0, 1fr))')
  })

  test('a pool column is a subgrid spanning every shared row', () => {
    const column = declarations(ruleBody(columnCss, 'column'))
    expect(column).toContain('display: grid')
    expect(column).toContain('grid-template-rows: subgrid')
    expect(column).toContain('grid-row: 1 / -1')
  })

  test('an empty role slot spans the same rows so its card keeps the column geometry', () => {
    const empty = declarations(ruleBody(emptyCss, 'empty'))
    expect(empty).toContain('grid-row: 1 / -1')
  })
})
