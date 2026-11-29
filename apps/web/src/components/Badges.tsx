import type { Me } from '@lol/api/schema-types'
import type { Role } from '@lol/shared'
import { ROLE_LABELS } from '@lol/shared'
import { Badge } from '@mantine/core'
import { reResolvedLabel, UNREADABLE_NOTICE } from '../lib/profile/account-state.ts'
import type { RankPair } from '../lib/profile/rank.ts'
import { rankQueueLabel, ranksToShow, TIER_COLORS } from '../lib/profile/rank.ts'

const COLORS: Record<Role, string> = {
  TOP: 'red',
  JGL: 'green',
  MID: 'blue',
  ADC: 'orange',
  SUP: 'grape',
}

export function RoleBadge({ role }: { role: Role }) {
  return (
    <Badge color={COLORS[role]} variant="light" w={64}>
      {ROLE_LABELS[role]}
    </Badge>
  )
}

/** Marks the one account used for the real Prime League games. */
export function MainBadge() {
  return (
    <Badge color="brand" variant="filled">
      main
    </Badge>
  )
}

/**
 * "Unverified" is a state, not an error: the account was typed in but never checked against Riot
 * (docs/ideas/integrations/riot-api.md §5). A checked account shows nothing — a second badge
 * saying "verified" would be noise on every row.
 */
export function UnverifiedBadge({ verifiedAt }: { verifiedAt: number | null }) {
  if (verifiedAt !== null) return null
  return (
    <Badge color="yellow" variant="light">
      unverified
    </Badge>
  )
}

/**
 * Riot returned a *different* puuid for this Riot ID and the row was repaired in place (B3). The
 * name beside this badge is the current one Riot gave, so the badge names when it changed.
 */
export function ReResolvedBadge({ reResolvedAt }: { reResolvedAt: number | null }) {
  if (reResolvedAt === null) return null

  return (
    <Badge color="blue" variant="light" title="Riot returned a new puuid for this Riot ID.">
      {reResolvedLabel(reResolvedAt)}
    </Badge>
  )
}

/**
 * Riot refuses this account's puuid and a lookup could not repair it: only a human can fix it, by
 * removing the account and adding it again (B3). Red because it contributes nothing until then.
 */
export function UnreadableBadge({ unreadable }: { unreadable: boolean }) {
  if (!unreadable) return null

  return (
    <Badge color="red" variant="light" title={UNREADABLE_NOTICE}>
      unreadable
    </Badge>
  )
}

/**
 * Only the states that are worth a word. An active membership is the normal case, and "captain"
 * is per team — the switcher already says which team you lead, so a role badge in the account
 * menu would be noise that is also easy to read as a global permission.
 */
export function StatusBadge({ me }: { me: Me }) {
  // null status == no membership in any team (as opposed to 'disabled', a decision)
  if (!me.status) return <Badge color="gray">no team</Badge>
  if (me.status === 'disabled') return <Badge color="red">disabled</Badge>
  return null
}

/**
 * The stored ranks, solo first, each saying which queue it is — "Solo Gold II", "Flex Silver IV".
 * Empty means unranked, which is a normal state, so nothing is rendered rather than a grey badge.
 */
export function RankBadges({ ranks }: { ranks: RankPair | null | undefined }) {
  return (
    <>
      {ranksToShow(ranks).map(({ queue, rank }) => (
        <Badge key={queue} color={TIER_COLORS[rank.tier]} variant="light">
          {rankQueueLabel(queue, rank)}
        </Badge>
      ))}
    </>
  )
}
