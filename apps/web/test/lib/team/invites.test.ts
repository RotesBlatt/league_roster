import { describe, expect, test } from 'bun:test'
import type { InviteDto } from '@lol/api/schema-types'
import { INVITE_TONES, inviteState } from '../../../src/lib/team/invites.ts'

/**
 * The invite state is derived, not stored: revoked wins, then expiry, then active. The table and
 * the mobile list both read it from here, so the two shapes cannot disagree about a state.
 */

const base: InviteDto = {
  id: 'i1',
  code: 'a',
  note: null,
  maxUses: 1,
  uses: 0,
  expiresAt: null,
  revokedAt: null,
  createdAt: 0,
  createdByName: null,
  path: '/join/a',
}

describe('inviteState', () => {
  test('an invite with no expiry and no revoke is active', () => {
    expect(inviteState(base)).toBe('active')
  })

  test('a past expiry is expired', () => {
    expect(inviteState({ ...base, expiresAt: 1 })).toBe('expired')
  })

  test('a future expiry is still active', () => {
    expect(inviteState({ ...base, expiresAt: Date.now() + 86_400_000 })).toBe('active')
  })

  test('a revoke wins over expiry', () => {
    expect(inviteState({ ...base, expiresAt: 1, revokedAt: 1 })).toBe('revoked')
  })

  test('each state has a tone, and only active asks for attention', () => {
    expect(INVITE_TONES.active).toBe('primary')
    expect(INVITE_TONES.expired).toBe('muted')
    expect(INVITE_TONES.revoked).toBe('danger')
  })
})
