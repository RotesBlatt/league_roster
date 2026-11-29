import { describe, expect, test } from 'bun:test'
import { noteDraft, noteEdited, noteWrite } from '../../src/lib/matches/note-draft.ts'

/**
 * The note editor's decisions, kept out of the component (match-history.md §9).
 *
 * Three questions the cell asks on every keystroke and every blur: what the input starts with, what
 * a save sends, and whether a save is needed at all. Each one is a plain function so the answer can
 * be pinned without a DOM.
 */
describe('what the editor starts with', () => {
  test('a missing note is an empty input, not the text "null"', () => {
    expect(noteDraft(null)).toBe('')
  })

  test('an existing note is shown as it was stored', () => {
    expect(noteDraft('good draft')).toBe('good draft')
  })
})

describe('what a save sends', () => {
  test('trims the way the API does, so the echoed note matches the input', () => {
    expect(noteWrite('  good draft  ')).toBe('good draft')
  })

  test('a blank input clears the note rather than storing whitespace', () => {
    expect(noteWrite('   ')).toBe('')
  })
})

describe('whether a save is needed', () => {
  test('an untouched note is not a write', () => {
    expect(noteEdited(null, '')).toBe(false)
    expect(noteEdited('good draft', 'good draft')).toBe(false)
    expect(noteEdited('good draft', '  good draft  ')).toBe(false)
  })

  test('a new note or a cleared one is a write', () => {
    expect(noteEdited(null, 'first note')).toBe(true)
    expect(noteEdited('good draft', '')).toBe(true)
  })
})
