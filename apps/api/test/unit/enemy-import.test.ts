import { describe, expect, test } from 'bun:test'
import { accountKey, diffEnemyImport } from '../../src/lib/enemy-import.ts'

/**
 * The import diff (matchdays.md §5.3). Re-pasting a link must never delete a row: an account that
 * vanished from the opponent's list gets `ignored = true`, so its manually assigned role and its
 * per-player notes survive a typo fix on their side.
 *
 * Pure and separate from the writer, because "which rows change" is the only interesting part and
 * a database would hide it.
 */
const existing = (
  id: string,
  gameName: string | null,
  tagLine: string | null,
  ignored = false,
) => ({ id, gameName, tagLine, ignored })

describe('diffEnemyImport (§5.3)', () => {
  test('a first paste is all adds', () => {
    const diff = diffEnemyImport(
      [],
      [
        { gameName: 'Chimmi Changa', tagLine: 'POA' },
        { gameName: 'Ekstase', tagLine: '7575' },
      ],
    )
    expect(diff.add).toEqual([
      { gameName: 'Chimmi Changa', tagLine: 'POA' },
      { gameName: 'Ekstase', tagLine: '7575' },
    ])
    expect(diff.keep).toEqual([])
    expect(diff.ignore).toEqual([])
  })

  test('the same link twice adds nothing and ignores nothing', () => {
    const rows = [existing('e1', 'Chimmi Changa', 'POA'), existing('e2', 'Ekstase', '7575')]
    const diff = diffEnemyImport(rows, [
      { gameName: 'Chimmi Changa', tagLine: 'POA' },
      { gameName: 'Ekstase', tagLine: '7575' },
    ])
    expect(diff.add).toEqual([])
    expect(diff.keep).toEqual(['e1', 'e2'])
    expect(diff.ignore).toEqual([])
  })

  test('matching folds case — op.gg and Riot disagree about it', () => {
    const diff = diffEnemyImport(
      [existing('e1', 'SamuRat', 'G314')],
      [{ gameName: 'samurat', tagLine: 'g314' }],
    )
    expect(diff.keep).toEqual(['e1'])
    expect(diff.add).toEqual([])
  })

  test('a renamed account: the old row is ignored, the new one added, the rest kept', () => {
    const rows = [existing('e1', 'OldName', 'POA'), existing('e2', 'Ekstase', '7575')]
    const diff = diffEnemyImport(rows, [
      { gameName: 'NewName', tagLine: 'POA' },
      { gameName: 'Ekstase', tagLine: '7575' },
    ])
    expect(diff.add).toEqual([{ gameName: 'NewName', tagLine: 'POA' }])
    expect(diff.ignore).toEqual(['e1'])
    expect(diff.keep).toEqual(['e2'])
  })

  test('an account that vanished is ignored, never deleted (§5.3)', () => {
    const rows = [existing('e1', 'Gone', 'POA'), existing('e2', 'Stays', '7575')]
    const diff = diffEnemyImport(rows, [{ gameName: 'Stays', tagLine: '7575' }])
    expect(diff.ignore).toEqual(['e1'])
    expect(diff.keep).toEqual(['e2'])
  })

  test('a coach row has no account and is never ignored by an import (§6.1)', () => {
    const rows = [existing('c1', null, null), existing('e1', 'Stays', '7575')]
    const diff = diffEnemyImport(rows, [{ gameName: 'Stays', tagLine: '7575' }])
    expect(diff.ignore).toEqual([])
    expect(diff.keep).toEqual(['e1'])
  })

  test('an account a human hid stays hidden when it reappears in the link (§5.4)', () => {
    const rows = [existing('e1', 'Hidden', 'POA', true)]
    const diff = diffEnemyImport(rows, [{ gameName: 'Hidden', tagLine: 'POA' }])
    // "keep" means "no write": un-hiding is a human decision, not a side effect of a re-paste
    expect(diff.keep).toEqual(['e1'])
    expect(diff.add).toEqual([])
  })

  test('the key is case-folded name#tag', () => {
    expect(accountKey({ gameName: 'Chimmi Changa', tagLine: 'POA' })).toBe('chimmi changa#poa')
  })
})
