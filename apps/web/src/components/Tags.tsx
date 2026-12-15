import type { Me } from '@lol/api/schema-types'
import type { Role, Tier } from '@lol/shared'
import { ROLE_LABELS } from '@lol/shared'
import { Box, Image } from '@mantine/core'
import { useState } from 'react'
import { reResolvedLabel, UNREADABLE_NOTICE } from '../lib/profile/account-state.ts'
import type { RankPair } from '../lib/profile/rank.ts'
import { rankQueueLabel, ranksToShow, TIER_COLORS } from '../lib/profile/rank.ts'
import { iconFor } from '../lib/ui/icons.ts'
import { rankEmblemSrc } from '../lib/ui/rank-emblem.ts'
import { roleIcon } from '../lib/ui/role-icons.ts'
import { AssetIcon } from './ui/AssetIcon.tsx'
import { Tag } from './ui/Tag.tsx'

/**
 * The account/roster facts as tags (ui-rework.md §4): role and rank are plain text facts with
 * League art beside them, "main" is the one gold marker, and true states are chips. No fixed
 * widths — a tag sized to its text is the only kind that survives a label change or a translation.
 */

export function RoleTag({ role }: { role: Role }) {
  const art = roleIcon(role)
  return (
    <Tag icon={art ? <AssetIcon src={art.src} size={14} /> : undefined}>
      {ROLE_LABELS[role] ?? role}
    </Tag>
  )
}

/** Marks the one account used for the real Prime League games. */
export function MainTag() {
  const Icon = iconFor('main')
  return (
    <Tag icon={<Icon size={12} />} tone="gold" shape="marker">
      main
    </Tag>
  )
}

/**
 * "Unverified" is a state, not an error: the account was typed in but never checked against Riot
 * (docs/ideas/integrations/riot-api.md §5). A checked account shows nothing — a second tag saying
 * "verified" would be noise on every row.
 */
export function UnverifiedTag({ verifiedAt }: { verifiedAt: number | null }) {
  if (verifiedAt !== null) return null
  const Icon = iconFor('unverified')
  return (
    <Tag icon={<Icon size={12} />} tone="muted" shape="chip">
      unverified
    </Tag>
  )
}

/**
 * Riot returned a *different* puuid for this Riot ID and the row was repaired in place (B3). The
 * name beside this tag is the current one Riot gave, so the tag names when it changed.
 */
export function ReResolvedTag({ reResolvedAt }: { reResolvedAt: number | null }) {
  if (reResolvedAt === null) return null

  return (
    <Tag tone="info" title="Riot returned a new puuid for this Riot ID.">
      {reResolvedLabel(reResolvedAt)}
    </Tag>
  )
}

/**
 * Riot refuses this account's puuid and a lookup could not repair it: only a human can fix it, by
 * removing the account and adding it again (B3). Danger because it contributes nothing until then.
 */
export function UnreadableTag({ unreadable }: { unreadable: boolean }) {
  if (!unreadable) return null

  return (
    <Tag tone="danger" shape="chip" title={UNREADABLE_NOTICE}>
      unreadable
    </Tag>
  )
}

/**
 * Only the states that are worth a word. An active membership is the normal case, and "captain"
 * is per team — the switcher already says which team you lead, so a role tag in the account menu
 * would be noise that is also easy to read as a global permission.
 */
export function StatusTag({ me }: { me: Me }) {
  // null status == no membership in any team (as opposed to 'disabled', a decision)
  if (!me.status)
    return (
      <Tag tone="muted" shape="chip">
        no team
      </Tag>
    )
  if (me.status === 'disabled') {
    const Icon = iconFor('disabled')
    return (
      <Tag icon={<Icon size={12} />} tone="danger" shape="chip">
        disabled
      </Tag>
    )
  }
  return null
}

/**
 * The tier emblem. A missing image becomes a small tier-coloured marker, so a broken asset still
 * reads as "Gold" — and Master and above are tier-only, never a division (ui-rework.md §6.2).
 */
function RankEmblem({ tier }: { tier: Tier }) {
  const src = rankEmblemSrc(tier)
  const [failed, setFailed] = useState(false)
  if (!src) return null
  if (failed) {
    return (
      <Box
        component="span"
        aria-hidden
        data-emblem-fallback={tier}
        w={10}
        h={10}
        bg={`${TIER_COLORS[tier]}.4`}
        style={{ display: 'inline-block', borderRadius: '50%' }}
      />
    )
  }

  return <Image src={src} alt="" w={16} h={16} fit="contain" onError={() => setFailed(true)} />
}

/**
 * The stored ranks, solo first, each saying which queue it is — "Solo Gold II", "Flex Silver IV".
 * Empty means unranked, which is a normal state, so nothing is rendered rather than a grey pill.
 */
export function RankTags({ ranks }: { ranks: RankPair | null | undefined }) {
  return (
    <>
      {ranksToShow(ranks).map(({ queue, rank }) => (
        <Tag key={queue} icon={<RankEmblem tier={rank.tier} />}>
          {rankQueueLabel(queue, rank)}
        </Tag>
      ))}
    </>
  )
}
