import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseSync } from 'vite'

/**
 * The ratchet scan test (i18n.md §7.2): user-facing string literals in the .tsx files under
 * apps/web/src — JSX text nodes and the props `label`, `title`, `placeholder`, `description`,
 * `aria-label`, `ariaLabel` — may only shrink. The count is compared against BASELINE; new raw
 * strings fail here, and migrating a page lowers BASELINE in the same patch.
 */

const BASELINE = 257

const SRC_DIR = join(import.meta.dir, '../../../src')
const USER_FACING_PROPS = new Set([
  'label',
  'title',
  'placeholder',
  'description',
  'aria-label',
  'ariaLabel',
])
const HAS_LETTER = /[A-Za-zÀ-ÿ]/

type Node = {
  type: string
  value?: { type?: string; value?: unknown } | string
  name?: { name?: string }
}

function tsxFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) files.push(...tsxFiles(path))
    else if (entry.endsWith('.tsx')) files.push(path)
  }
  return files.sort()
}

function walk(node: unknown, visit: (node: Node) => void): void {
  if (!node || typeof node !== 'object') return
  const n = node as Node
  if (n.type) visit(n)
  for (const key of Object.keys(n)) {
    const value = (n as Record<string, unknown>)[key]
    if (Array.isArray(value)) {
      for (const child of value) walk(child, visit)
    } else if (value && typeof value === 'object') walk(value, visit)
  }
}

/** User-facing raw strings in one file, as `file: text` entries for the failure message. */
function rawStringsIn(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  const { program } = parseSync(file, source, { lang: 'tsx' })
  const entries: string[] = []
  walk(program, (node) => {
    if (node.type === 'JSXText') {
      const text = String(node.value ?? '')
        .replace(/\s+/g, ' ')
        .trim()
      if (text !== '' && HAS_LETTER.test(text)) entries.push(text)
    }
    if (node.type === 'JSXAttribute') {
      const name = node.name?.name
      if (name === undefined || !USER_FACING_PROPS.has(name)) return
      const value = node.value
      if (typeof value !== 'object' || value === undefined || value.type !== 'Literal') return
      if (typeof value.value !== 'string') return
      const text = value.value.trim()
      if (text !== '' && HAS_LETTER.test(text)) entries.push(`${name}="${text}"`)
    }
  })
  return entries
}

describe('raw-string ratchet', () => {
  test('user-facing raw strings in src/**/*.tsx stay within the baseline', () => {
    const offenders: string[] = []
    let count = 0
    for (const file of tsxFiles(SRC_DIR)) {
      const entries = rawStringsIn(file)
      count += entries.length
      for (const entry of entries) offenders.push(`${relative(SRC_DIR, file)}: ${entry}`)
    }
    expect(
      count,
      `raw-string count ${count} exceeds baseline ${BASELINE}; migrate these:\n${offenders.join('\n')}`,
    ).toBeLessThanOrEqual(BASELINE)
  })
})
