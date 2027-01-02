import type { Role } from '@lol/shared'
import { roleLabel } from '../labels.ts'

/**
 * League's position glyphs from CommunityDragon (ui-rework.md §6.1), verified live at
 * `rcp-fe-lol-static-assets/global/default/svg/position-<name>.svg` for all five roles.
 *
 * A missing asset is a placeholder, never a throw: `roleIcon()` returns `undefined` outside the
 * union, and the caller renders the role word alone. The label is resolved at call time through
 * `roleLabel()`, so the glyph follows the reader's locale.
 */
const BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/svg'

export type RoleArt = { src: string; label: string }

const ROLE_GLYPHS: Record<Role, string> = {
  TOP: `${BASE}/position-top.svg`,
  JGL: `${BASE}/position-jungle.svg`,
  MID: `${BASE}/position-middle.svg`,
  ADC: `${BASE}/position-bottom.svg`,
  SUP: `${BASE}/position-utility.svg`,
}

/** `string` on purpose: a server value outside the union has no glyph. */
export function roleIcon(role: string): RoleArt | undefined {
  const src = ROLE_GLYPHS[role as Role]
  if (src === undefined) return undefined
  return { src, label: roleLabel(role as Role) }
}
