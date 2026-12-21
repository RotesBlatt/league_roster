import { describe, expect, test } from 'bun:test'
import type { RosterEntryDto } from '@lol/api/schema-types'
import { rosterStatusSummary } from '../../../src/lib/team/roster-summary.ts'

const row = (isActive: boolean): RosterEntryDto => ({
  id: 'e',
  userId: 'u',
  displayName: 'X',
  role: null,
  note: null,
  isActive,
  account: null,
})

describe('rosterStatusSummary', () => {
  test('counts active rows and names the inactive half only when someone sits out', () => {
    expect(rosterStatusSummary([row(true), row(true), row(false)])).toBe('2 active · 1 inactive')
    expect(rosterStatusSummary([row(true), row(true)])).toBe('2 active')
  })

  test('an empty roster says zero rather than nothing', () => {
    expect(rosterStatusSummary([])).toBe('0 active')
  })
})
