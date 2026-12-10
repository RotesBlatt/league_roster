import { describe, expect, test } from 'bun:test'
import { majorityPlatform } from '../../src/lib/team-platform.ts'

/**
 * The club's platform (matchdays.md §5.2, §8.1): the region an enemy's op.gg/deeplol link needs.
 *
 * It is derived from the team's **own accounts**, because that is the honest source — a scrim
 * opponent plays on the same server we do, and nobody types a region per matchday. A migration-free
 * answer to "where do these links point", with a deterministic tie-break so two page loads cannot
 * disagree.
 */
describe('majorityPlatform', () => {
  test('the most common platform wins', () => {
    expect(majorityPlatform(['euw1', 'euw1', 'na1'])).toBe('euw1')
  })

  test('a team with no accounts falls back to the default, not to null', () => {
    expect(majorityPlatform([])).toBe('euw1')
  })

  test('a tie is broken alphabetically, so the answer is stable', () => {
    expect(majorityPlatform(['na1', 'euw1'])).toBe('euw1')
    expect(majorityPlatform(['euw1', 'na1'])).toBe('euw1')
  })

  test('an unknown value is ignored rather than returned', () => {
    expect(majorityPlatform(['nonsense', 'na1'])).toBe('na1')
    expect(majorityPlatform(['nonsense'])).toBe('euw1')
  })
})
