import {
  IconAlertTriangle,
  IconBan,
  IconCheck,
  IconClock,
  IconCrown,
  IconHistory,
  IconRefresh,
  IconSchool,
  IconStarFilled,
  IconUserPlus,
  type TablerIcon,
} from '@tabler/icons-react'

/**
 * The icon vocabulary (ui-rework.md §6.4): one table so a glyph is chosen once and stays put.
 * Icons placed beside text are decorative — the text stays the carrier of the fact.
 */
export const ICON_KINDS = [
  'saved',
  'verified',
  'unverified',
  'main',
  'captain',
  'disabled',
  'history',
  'patch-current',
  'patch-stale',
  'sub',
  'coach',
] as const

export type IconKind = (typeof ICON_KINDS)[number]

const ICONS: Record<IconKind, TablerIcon> = {
  saved: IconCheck,
  verified: IconCheck,
  unverified: IconAlertTriangle,
  main: IconStarFilled,
  captain: IconCrown,
  disabled: IconBan,
  history: IconHistory,
  'patch-current': IconClock,
  'patch-stale': IconRefresh,
  sub: IconUserPlus,
  coach: IconSchool,
}

export function iconFor(kind: IconKind): TablerIcon {
  return ICONS[kind]
}
