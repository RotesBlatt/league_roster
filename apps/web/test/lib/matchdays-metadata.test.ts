import { describe, expect, test } from 'bun:test'
import {
  archiveAction,
  metaDraftFromMatchday,
  metaPatch,
} from '../../src/lib/matchdays/metadata.ts'

/**
 * Editing a matchday's own fields (matchdays.md §8.2, §9, §12). The patch is **minimal on purpose**:
 * a field the member did not touch is not sent, so a PATCH of the note cannot blank the draft link.
 */
const matchday = {
  note: 'sub toplaner, no comms',
  draftUrl: 'https://drafter.lol/de/x?game=1',
  multisearchUrl: 'https://op.gg/de/lol/multisearch/euw2?summoners=a%23b',
}

describe('metaDraftFromMatchday / metaPatch', () => {
  test('an untouched draft produces an empty patch — nothing is sent', () => {
    const draft = metaDraftFromMatchday(matchday)
    expect(metaPatch(draft, matchday)).toEqual({})
  })

  test('only the changed field travels', () => {
    const draft = { ...metaDraftFromMatchday(matchday), note: 'jungler pathing' }
    expect(metaPatch(draft, matchday)).toEqual({ note: 'jungler pathing' })
  })

  test('clearing a field sends null, not an empty string', () => {
    const draft = { ...metaDraftFromMatchday(matchday), draftUrl: '   ' }
    expect(metaPatch(draft, matchday)).toEqual({ draftUrl: null })
  })

  test('a stored null renders as an empty input, and back to null', () => {
    const empty = { note: null, draftUrl: null, multisearchUrl: null }
    expect(metaDraftFromMatchday(empty)).toEqual({ note: '', draftUrl: '', multisearchUrl: '' })
    expect(metaPatch(metaDraftFromMatchday(empty), empty)).toEqual({})
  })
})

describe('archiveAction (§12)', () => {
  test('a live matchday offers "archivieren", an archived one "entsperren"', () => {
    expect(archiveAction('scheduled')).toEqual({ next: 'archived', label: 'Archivieren' })
    expect(archiveAction('played')).toEqual({ next: 'archived', label: 'Archivieren' })
    expect(archiveAction('archived')).toEqual({ next: 'scheduled', label: 'Entsperren' })
  })
})
