import { describe, expect, test } from 'bun:test'
import {
  accountLabel,
  reResolvedLabel,
  unreadableAccounts,
} from '../../../src/lib/profile/account-state.ts'

/**
 * The two words a repaired or unreadable account says (B3). Plain functions, so the profile and the
 * roster cannot word the same state differently.
 */

describe('reResolvedLabel', () => {
  test('names the day Riot handed back a new puuid', () => {
    // UTC on purpose: the stamp is a server event, and the badge must not move by a day per viewer
    expect(reResolvedLabel(Date.UTC(2026, 10, 29, 12, 0, 0), 'en')).toBe('re-resolved 29 Nov 2026')
    expect(reResolvedLabel(Date.UTC(2026, 10, 29, 12, 0, 0), 'de')).toBe(
      're-resolved 29. Nov. 2026',
    )
  })
})

describe('unreadableAccounts', () => {
  test('only the accounts Riot cannot read, keeping the list order', () => {
    const accounts = [
      { id: 'a', gameName: 'One', tagLine: 'EUW', unreadable: false },
      { id: 'b', gameName: 'Two', tagLine: 'EUW', unreadable: true },
      { id: 'c', gameName: 'Three', tagLine: 'EUW', unreadable: true },
    ]

    expect(unreadableAccounts(accounts).map(accountLabel)).toEqual(['Two#EUW', 'Three#EUW'])
  })

  test('a healthy list has nothing to warn about', () => {
    expect(
      unreadableAccounts([{ id: 'a', gameName: 'One', tagLine: 'EUW', unreadable: false }]),
    ).toEqual([])
  })
})
