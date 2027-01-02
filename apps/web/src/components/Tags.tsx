import type { Me } from '@lol/api/schema-types'
import type { Role } from '@lol/shared'
import { ROLES } from '@lol/shared'
import { m } from '@paraglide/messages.js'
import { roleLabel } from '../lib/labels.ts'
import { reResolvedLabel, UNREADABLE_NOTICE } from '../lib/profile/account-state.ts'
import type { RankPair } from '../lib/profile/rank.ts'
import { rankQueueLabel, ranksToShow } from '../lib/profile/rank.ts'
import { iconFor } from '../lib/ui/icons.ts'
import { roleIcon } from '../lib/ui/role-icons.ts'
import { AssetIcon } from './ui/AssetIcon.tsx'
import { RankEmblem } from './ui/RankEmblem.tsx'
import { Tag } from './ui/Tag.tsx'

/**
 * The account/roster facts as tags (ui-rework.md §4): role and rank are plain text facts with
 * League art beside them, "main" is the one gold marker, and true states are chips. No fixed
 * widths — a tag sized to its text is the only kind that survives a label change or a translation.
 */

export function RoleTag({ role }: { role: Role }) {
  const art = roleIcon(role)
  return (
    <Tag icon={art ? <AssetIcon src={art.src} size={18} /> : undefined}>
      {ROLES.includes(role) ? roleLabel(role) : role}
    </Tag>
  )
}

/** Marks the one account used for the real Prime League games. */
export function MainTag() {
  const Icon = iconFor('main')
  return (
    <Tag icon={<Icon size={12} />} tone="gold" shape="marker">
      {m.tags_main()}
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
      {m.tags_unverified()}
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
    <Tag tone="info" title={m.tags_reresolved_title()}>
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
      {m.tags_unreadable()}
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
        {m.tags_no_team()}
      </Tag>
    )
  if (me.status === 'disabled') {
    const Icon = iconFor('disabled')
    return (
      <Tag icon={<Icon size={12} />} tone="danger" shape="chip">
        {m.tags_disabled()}
      </Tag>
    )
  }
  return null
}

/**
 * The stored ranks, solo first, each saying which queue it is — "Solo Gold II", "Flex Silver IV".
 * Empty means unranked, which is a normal state, so nothing is rendered rather than a grey pill.
 * `showMasterPlusLp` adds LP beside the emblem for Master+ ranks only (the profile account row).
 */
export function RankTags({
  ranks,
  showMasterPlusLp = false,
}: {
  ranks: RankPair | null | undefined
  showMasterPlusLp?: boolean
}) {
  return (
    <>
      {ranksToShow(ranks).map(({ queue, rank }) => (
        <Tag key={queue} icon={<RankEmblem tier={rank.tier} />}>
          {rankQueueLabel(queue, rank, showMasterPlusLp)}
        </Tag>
      ))}
    </>
  )
}
