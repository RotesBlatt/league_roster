import { describe, expect, test } from 'bun:test'
import {
  draftFromGame,
  gamePatch,
  noteTimestamp,
  timestampLabel,
  watchLink,
} from '../../src/lib/matchdays/game-row.ts'

/**
 * One game row's editing rule (matchdays.md §2.1, §8.3). The manual path is the product: a member
 * types W/L, side and a VOD at 23:40 on a phone, so the payload is the whole row — never a diff that
 * could leave a field stale.
 */

const game = {
  id: 'g1',
  idx: 1,
  result: 'win' as const,
  side: 'blue' as const,
  vodUrl: 'https://youtu.be/abc',
  vodNote: '19:42 first blood',
}

describe('draftFromGame / gamePatch', () => {
  test('the draft keeps blanks as blanks and the patch sends them as null', () => {
    const draft = draftFromGame({ ...game, vodUrl: null, vodNote: null })
    expect(draft).toEqual({ result: 'win', side: 'blue', vodUrl: '', vodNote: '' })

    expect(gamePatch(draft)).toEqual({
      result: 'win',
      side: 'blue',
      vodUrl: null,
      vodNote: null,
    })
  })

  test('unset result and side are null, not the string "none"', () => {
    const draft = draftFromGame({ ...game, result: null, side: null })
    expect(gamePatch(draft)).toEqual({
      result: null,
      side: null,
      vodUrl: 'https://youtu.be/abc',
      vodNote: '19:42 first blood',
    })
  })

  test('typed text is trimmed, so a stray space is not a stored note', () => {
    const draft = { ...draftFromGame(game), vodNote: '  28:10 Baron throw  ' }
    expect(gamePatch(draft).vodNote).toBe('28:10 Baron throw')
  })
})

describe('noteTimestamp (§8.3)', () => {
  test('the first mm:ss in a free-text note is seconds', () => {
    expect(noteTimestamp('19:42 first blood')).toBe(1182)
    expect(noteTimestamp('first blood at 0:05')).toBe(5)
  })

  test('an hour-long timestamp is understood', () => {
    expect(noteTimestamp('1:19:42 late game')).toBe(4782)
  })

  test('a note without a timestamp is null, and so is a nonsense one', () => {
    expect(noteTimestamp('no comms')).toBeNull()
    expect(noteTimestamp('19:99 nope')).toBeNull()
    expect(noteTimestamp(null)).toBeNull()
  })
})

describe('watchLink (§8.3)', () => {
  test('a YouTube VOD plus a timestamp opens at that moment', () => {
    expect(watchLink(game)).toBe('https://youtu.be/abc?t=1182')
  })

  test('a non-YouTube VOD keeps working, just without the jump', () => {
    expect(watchLink({ ...game, vodUrl: 'https://twitch.tv/videos/1' })).toBe(
      'https://twitch.tv/videos/1',
    )
  })

  test('no link means no link — a dead anchor is worse than none', () => {
    expect(watchLink({ ...game, vodUrl: null })).toBeNull()
  })
})

describe('timestampLabel (§8.3)', () => {
  test('the note’s timestamp, formatted the way people write it', () => {
    expect(timestampLabel('19:42 first blood')).toBe('19:42')
    expect(timestampLabel('1:19:42 late game')).toBe('1:19:42')
  })

  test('no timestamp means no label, so the button just says "VOD ansehen"', () => {
    expect(timestampLabel('no comms')).toBeNull()
    expect(timestampLabel(null)).toBeNull()
  })
})
