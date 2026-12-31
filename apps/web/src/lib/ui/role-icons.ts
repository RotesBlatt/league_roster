import type { Role } from '@lol/shared'
import { ROLE_LABELS } from '../labels.ts'

/**
 * League's position glyphs from CommunityDragon (ui-rework.md §6.1), verified live at
 * `rcp-fe-lol-static-assets/global/default/svg/position-<name>.svg` for all five roles.
 *
 * A missing asset is a placeholder, never a throw: `roleIcon()` returns `undefined` outside the
 * union, and the caller renders the role word alone.
 */
const BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/svg'

export type RoleArt = { src: string; label: string }

export const ROLE_ICONS: Record<Role, RoleArt> = {
  TOP: { src: `${BASE}/position-top.svg`, label: ROLE_LABELS.TOP },
  JGL: { src: `${BASE}/position-jungle.svg`, label: ROLE_LABELS.JGL },
  MID: { src: `${BASE}/position-middle.svg`, label: ROLE_LABELS.MID },
  ADC: { src: `${BASE}/position-bottom.svg`, label: ROLE_LABELS.ADC },
  SUP: { src: `${BASE}/position-utility.svg`, label: ROLE_LABELS.SUP },
}

/** `string` on purpose: a server value outside the union has no glyph. */
export function roleIcon(role: string): RoleArt | undefined {
  return ROLE_ICONS[role as Role]
}
