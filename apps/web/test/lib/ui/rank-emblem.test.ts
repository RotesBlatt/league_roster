import { describe, expect, test } from 'bun:test'
import { TIERS } from '@lol/shared'
import { rankEmblemSrc } from '../../../src/lib/ui/rank-emblem.ts'

/**
 * One emblem per tier (ui-rework.md §6.2): the crest is derived from the shared `Tier` union only,
 * so division can never appear in a path and an unknown tier gets nothing instead of a broken image.
 */
describe('rank emblems', () => {
  test('every tier has its own emblem file', () => {
    const srcs = TIERS.map((tier) => rankEmblemSrc(tier))
    for (const src of srcs) {
      expect(src).toMatch(
        /^https:\/\/raw\.communitydragon\.org\/latest\/.*\/ranked-emblem\/emblem-[a-z]+\.png$/,
      )
    }
    expect(new Set(srcs).size).toBe(TIERS.length)
  })

  test('master and above have emblems too — tier only, never a division', () => {
    expect(rankEmblemSrc('MASTER')).toContain('/emblem-master.png')
    expect(rankEmblemSrc('GRANDMASTER')).toContain('/emblem-grandmaster.png')
    expect(rankEmblemSrc('CHALLENGER')).toContain('/emblem-challenger.png')
  })

  test('an unknown tier gets no crest', () => {
    expect(rankEmblemSrc('WOOD')).toBeUndefined()
  })
})
