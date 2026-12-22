import { describe, expect, it } from 'bun:test'
import { h2hSummary } from '../../src/lib/matchdays/h2h.ts'

/**
 * The head-to-head tag (ui-rework slice 7): wins–losses against one opponent over **every**
 * matchday in the list — the window toggle must not change a rivalry fact, and the rivalry is not
 * capped. Draws and incomplete series are not wins or losses (§4/§10.2 of the Bilanz rules), and
 * an opponent with no decided history has no tag at all.
 */

/** newest-first, like the list route returns them */
const md = (opponentId: string, outcome: string) => ({ opponentId, outcome })

describe('h2hSummary', () => {
  it('counts wins and losses over every matchday against the opponent', () => {
    const rows = [
      md('owls', 'win'),
      md('owls', 'loss'),
      md('owls', 'win'),
      md('owls', 'loss'),
      md('owls', 'win'),
    ]
    expect(h2hSummary(rows, 'owls')).toEqual({ wins: 3, losses: 2, considered: 5 })
  })

  it('ignores matchdays against other opponents', () => {
    const rows = [md('owls', 'win'), md('ward', 'loss'), md('owls', 'win')]
    expect(h2hSummary(rows, 'owls')).toEqual({ wins: 2, losses: 0, considered: 2 })
  })

  it('does not count draws or incomplete series as wins or losses', () => {
    const rows = [md('owls', 'draw'), md('owls', 'incomplete'), md('owls', 'win')]
    expect(h2hSummary(rows, 'owls')).toEqual({ wins: 1, losses: 0, considered: 3 })
  })

  it('returns null when there is no decided history', () => {
    expect(h2hSummary([md('owls', 'incomplete')], 'owls')).toBeNull()
    expect(h2hSummary([md('owls', 'draw')], 'owls')).toBeNull()
    expect(h2hSummary([], 'owls')).toBeNull()
    expect(h2hSummary([md('ward', 'win')], 'owls')).toBeNull()
  })

  it('counts a young rivalry as it is', () => {
    const rows = [md('owls', 'win'), md('owls', 'loss')]
    expect(h2hSummary(rows, 'owls')).toEqual({ wins: 1, losses: 1, considered: 2 })
  })
})
