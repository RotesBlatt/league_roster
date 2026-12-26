import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Token drift guard (ui-rework.md §11.2/§11.5): console surfaces and semantic text read the
 * palette tokens in tokens.css, not Mantine's default colour variables or named colours.
 */
const read = (path: string) => readFileSync(resolve(import.meta.dir, '../..', path), 'utf8')

describe('console colour tokens', () => {
  test('MatchdayDetail.module.css uses muted/border/cyan tokens, not Mantine colours', () => {
    const css = read('src/components/matchdays/MatchdayDetail.module.css')
    expect(css).not.toContain('var(--mantine-color-')
    expect(css).toContain('var(--text-muted)')
    expect(css).toContain('var(--border)')
    expect(css).toContain('var(--cyan)')
  })

  test('the welcome all-set line uses the success token', () => {
    const page = read('src/pages/WelcomePage.tsx')
    expect(page).not.toContain('c="green"')
    expect(page).toContain('var(--success)')
  })

  test('champion winrate tones use palette tokens', () => {
    const table = read('src/components/matches/ChampionStatsTable.tsx')
    expect(table).not.toContain('var(--mantine-color-')
    expect(table).toContain('var(--text-muted)')
    expect(table).toContain('var(--success)')
    expect(table).toContain('var(--gold)')
    expect(table).toContain('var(--danger-strong)')
  })
})
