import { describe, expect, test } from 'bun:test'
import { ladderScore } from '../src/index.ts'

describe('ladderScore', () => {
  test('unranked has no score, so the chart can break its line', () => {
    expect(ladderScore({ tier: null, division: null, lp: null })).toBeNull()
  })

  test('Iron IV 0 LP starts the ladder at 0', () => {
    expect(ladderScore({ tier: 'IRON', division: 'IV', lp: 0 })).toBe(0)
  })

  test('LP moves the score inside one division', () => {
    expect(ladderScore({ tier: 'IRON', division: 'IV', lp: 75 })).toBe(75)
  })

  test('divisions step up by 100 LP, IV lowest through I highest', () => {
    expect(ladderScore({ tier: 'IRON', division: 'III', lp: 0 })).toBe(100)
    expect(ladderScore({ tier: 'IRON', division: 'II', lp: 0 })).toBe(200)
    expect(ladderScore({ tier: 'IRON', division: 'I', lp: 0 })).toBe(300)
  })

  test('tiers below Master step by 400 and include LP', () => {
    expect(ladderScore({ tier: 'BRONZE', division: 'IV', lp: 0 })).toBe(400)
    expect(ladderScore({ tier: 'GOLD', division: 'II', lp: 45 })).toBe(1445)
    expect(ladderScore({ tier: 'DIAMOND', division: 'I', lp: 100 })).toBe(2800)
  })

  test('Master 0 LP meets Diamond I 100 LP at the top of the division ladder', () => {
    expect(ladderScore({ tier: 'MASTER', division: null, lp: 0 })).toBe(2800)
  })

  test('Master and above are one continuous LP ladder', () => {
    expect(ladderScore({ tier: 'MASTER', division: null, lp: 120 })).toBe(2920)
    expect(ladderScore({ tier: 'GRANDMASTER', division: null, lp: 500 })).toBe(3300)
    expect(ladderScore({ tier: 'CHALLENGER', division: null, lp: 1200 })).toBe(4000)
  })
})
