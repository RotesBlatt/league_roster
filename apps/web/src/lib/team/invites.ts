import type { InviteDto } from '@lol/api/schema-types'

/** The settled state of an invite: derived from the row, never stored. */
export type InviteState = 'active' | 'expired' | 'revoked'

/**
 * Revoked wins, then expiry, then active — the same order the table and the mobile list read, so
 * the two shapes cannot disagree about a state.
 */
export function inviteState(invite: InviteDto): InviteState {
  const expired = invite.expiresAt !== null && invite.expiresAt < Date.now()
  return invite.revokedAt ? 'revoked' : expired ? 'expired' : 'active'
}

/** Active is the only state that needs attention; the rest are settled. */
export const INVITE_TONES = { active: 'primary', expired: 'muted', revoked: 'danger' } as const
