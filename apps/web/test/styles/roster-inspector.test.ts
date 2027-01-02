import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Roster inspector layout: the selected-player panel gets more width, and the table's trailing
 * Active + actions columns stay compact so the table gives that width up.
 */
const read = (path: string) => readFileSync(resolve(import.meta.dir, '../..', path), 'utf8')

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('roster inspector layout', () => {
  const css = read('src/pages/RosterPage.module.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const page = read('src/pages/RosterPage.tsx')

  test('the inspector column is 360px wide', () => {
    expect(ruleBody(css, '.grid')).toContain('360px')
  })

  test('rank names stay on one line', () => {
    expect(ruleBody(css, '.rankName')).toContain('white-space: nowrap')
    expect(page).toContain('styles.rankName')
  })

  test('the trailing table columns are compact', () => {
    expect(page).toContain('<Table.Th w={72}>{m.roster_col_active()}</Table.Th>')
    expect(page).toContain('<Table.Th w={44} />')
  })
})
