import type { Tier } from '@lol/shared'

/**
 * One emblem per tier from CommunityDragon (ui-rework.md §6.2), verified live for all ten tiers at
 * `ranked-emblem/emblem-<tier>.png`.
 *
 * Division is deliberately not an input: the shared `Tier` union is the only source of a crest, so
 * a fake "Challenger IV" cannot get one. `TIER_COLORS` stays the text fallback when an image fails.
 */
const BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/ranked-emblem'

const EMBLEM_FILES: Record<Tier, string> = {
  IRON: 'emblem-iron.png',
  BRONZE: 'emblem-bronze.png',
  SILVER: 'emblem-silver.png',
  GOLD: 'emblem-gold.png',
  PLATINUM: 'emblem-platinum.png',
  EMERALD: 'emblem-emerald.png',
  DIAMOND: 'emblem-diamond.png',
  MASTER: 'emblem-master.png',
  GRANDMASTER: 'emblem-grandmaster.png',
  CHALLENGER: 'emblem-challenger.png',
}

export function rankEmblemSrc(tier: string): string | undefined {
  const file = EMBLEM_FILES[tier as Tier]
  return file ? `${BASE}/${file}` : undefined
}
