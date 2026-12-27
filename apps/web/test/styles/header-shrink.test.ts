import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Header shrink order (ui-rework.md §11.3): when a long team name meets the right-hand
 * controls, only the team switcher label gives way — the avatar/profile button keeps its size.
 */
const read = (path: string) => readFileSync(resolve(import.meta.dir, '../..', path), 'utf8')

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('header shrink order', () => {
  const css = read('src/components/AppLayout.module.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const switcher = read('src/components/team/TeamSwitcher.tsx')

  test('the profile menu never shrinks', () => {
    expect(ruleBody(css, '.profile')).toContain('flex-shrink: 0')
  })

  test('the wordmark is left untouched by the shrink rules', () => {
    const wordmark = ruleBody(css, '.wordmark')
    expect(wordmark).not.toContain('overflow: hidden')
    expect(wordmark).not.toContain('text-overflow: ellipsis')
  })

  test('the team switcher label is the one that ellipsizes', () => {
    expect(switcher).toContain('textOverflow:')
    expect(switcher).toContain("'ellipsis'")
  })

  test('AppLayout tags the profile menu with the non-shrinking class', () => {
    expect(read('src/components/AppLayout.tsx')).toContain('className={styles.profile}')
  })
})
