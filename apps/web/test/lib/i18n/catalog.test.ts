import { describe, expect, test } from 'bun:test'
import de from '../../../messages/de.json'
import en from '../../../messages/en.json'

/**
 * The parity test that makes "the German UI is complete" a build fact (i18n.md §7.1): both
 * catalogs must carry exactly the same key sets, and no value may be empty. A key renamed in
 * one file only, or a translation left blank, fails here instead of showing up in a member's UI.
 */

type Catalog = Record<string, string>

const keySet = (catalog: Catalog) => Object.keys(catalog).sort()

describe('message catalog parity', () => {
  test('en and de have exactly the same key sets', () => {
    expect(keySet(de)).toEqual(keySet(en))
  })

  test('no value is empty in either catalog', () => {
    for (const [name, catalog] of [
      ['en', en],
      ['de', de],
    ] as const) {
      for (const [key, value] of Object.entries(catalog)) {
        expect(value.trim(), `${name}.${key}`).not.toBe('')
      }
    }
  })
})
