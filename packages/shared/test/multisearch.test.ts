import { describe, expect, test } from 'bun:test'
import { type MultisearchResult, parseAccountList, parseMultisearch } from '../src/multisearch.ts'

/** Narrow to the success branch or fail the test with the error message. */
function ok(result: MultisearchResult) {
  if ('error' in result) throw new Error(`unexpected error: ${result.error}`)
  return result
}

const REAL_URL =
  'https://op.gg/de/lol/multisearch/euw2?summoners=Chimmi+Changa%23POA%2CEkstase%237575%2CJeremylord%23lord%2CKhalid+Kashmir%23187%2CSamuRat%23G314'

describe('parseMultisearch', () => {
  test('parses the real pasted multisearch URL', () => {
    const { platformHint, accounts, warnings } = ok(parseMultisearch(REAL_URL))
    expect(platformHint).toBe('euw2')
    expect(accounts).toEqual([
      { gameName: 'Chimmi Changa', tagLine: 'POA' },
      { gameName: 'Ekstase', tagLine: '7575' },
      { gameName: 'Jeremylord', tagLine: 'lord' },
      { gameName: 'Khalid Kashmir', tagLine: '187' },
      { gameName: 'SamuRat', tagLine: 'G314' },
    ])
    expect(warnings).toEqual([])
  })

  test('extracts the platform hint from the shard segment, or null', () => {
    const noShard = ok(parseMultisearch('https://op.gg/lol/multisearch?summoners=Foo%231'))
    expect(noShard.platformHint).toBeNull()

    const euw = ok(parseMultisearch('https://op.gg/de/lol/multisearch/euw?summoners=Foo%231'))
    expect(euw.platformHint).toBe('euw')
  })

  test('errors when there is no summoners param', () => {
    const result = parseMultisearch('https://op.gg/de/lol/multisearch/euw2')
    expect('error' in result).toBe(true)
  })

  test('errors on a non-op.gg URL', () => {
    const result = parseMultisearch('https://example.com/lol/multisearch/euw2?summoners=Foo%231')
    expect('error' in result).toBe(true)
  })

  test('drops empty entries and trailing commas', () => {
    const { accounts } = ok(
      parseMultisearch('https://op.gg/de/lol/multisearch/euw?summoners=Foo%231%2C%2CBar%232%2C'),
    )
    expect(accounts).toEqual([
      { gameName: 'Foo', tagLine: '1' },
      { gameName: 'Bar', tagLine: '2' },
    ])
  })

  test('warns on fewer than 5 accounts', () => {
    const { warnings } = ok(
      parseMultisearch('https://op.gg/de/lol/multisearch/euw?summoners=Foo%231%2CBar%232'),
    )
    expect(warnings.length).toBeGreaterThan(0)
  })

  test('warns on more than 8 accounts', () => {
    const many = Array.from({ length: 9 }, (_, i) => `P${i}%23${i}`).join('%2C')
    const { warnings } = ok(
      parseMultisearch(`https://op.gg/de/lol/multisearch/euw?summoners=${many}`),
    )
    expect(warnings.length).toBeGreaterThan(0)
  })

  test('caps at 10 accounts', () => {
    const many = Array.from({ length: 15 }, (_, i) => `P${i}%23${i}`).join('%2C')
    const { accounts } = ok(
      parseMultisearch(`https://op.gg/de/lol/multisearch/euw?summoners=${many}`),
    )
    expect(accounts.length).toBe(10)
  })

  test('warns on an entry without a tag', () => {
    const { warnings } = ok(
      parseMultisearch('https://op.gg/de/lol/multisearch/euw?summoners=Foo%231%2CNameless'),
    )
    expect(warnings.some((w) => w.includes('Nameless'))).toBe(true)
  })

  test('warns on duplicates', () => {
    const { warnings } = ok(
      parseMultisearch('https://op.gg/de/lol/multisearch/euw?summoners=Foo%231%2Cfoo%231'),
    )
    expect(warnings.some((w) => w.toLowerCase().includes('duplicate'))).toBe(true)
  })

  test('warns on a raw # in the pasted string (fragment truncation)', () => {
    const { warnings } = ok(
      parseMultisearch('https://op.gg/de/lol/multisearch/euw?summoners=Foo#1,Bar#2'),
    )
    expect(warnings.some((w) => w.includes('#'))).toBe(true)
  })
})

describe('parseAccountList', () => {
  test('parses newline-separated Name#TAG lines', () => {
    const { platformHint, accounts } = ok(parseAccountList('Chimmi Changa#POA\nEkstase#7575'))
    expect(accounts).toEqual([
      { gameName: 'Chimmi Changa', tagLine: 'POA' },
      { gameName: 'Ekstase', tagLine: '7575' },
    ])
    expect(platformHint).toBeNull()
  })

  test('accepts comma-separated entries too', () => {
    const { accounts } = ok(parseAccountList('Foo#1, Bar#2'))
    expect(accounts).toEqual([
      { gameName: 'Foo', tagLine: '1' },
      { gameName: 'Bar', tagLine: '2' },
    ])
  })

  test('warns on entries without a tag and on duplicates', () => {
    const { warnings } = ok(parseAccountList('Foo#1\nFoo#1\nNameless'))
    expect(warnings.length).toBeGreaterThanOrEqual(2)
  })

  test('errors on empty input', () => {
    expect('error' in parseAccountList('   \n ')).toBe(true)
    expect('error' in parseAccountList('')).toBe(true)
  })
})
