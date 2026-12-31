import type { Platform, PoolKind, Role } from '@lol/shared'

/**
 * Display labels for the shared enums (i18n.md §2b). The enums live in `packages/shared` because
 * the API reads them; the words that render them live here because only the web shows them, and a
 * later i18n slice replaces these literals with `m.*` message calls without touching the API.
 */
export const ROLE_LABELS: Record<Role, string> = {
  TOP: 'Top',
  JGL: 'Jungle',
  MID: 'Mid',
  ADC: 'ADC',
  SUP: 'Support',
}

export const POOL_KIND_LABELS: Record<PoolKind, string> = {
  main: 'Main',
  situational: 'Situational',
  blind: 'Blind-pickable',
  wip: 'Learning',
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  br1: 'Brazil',
  eun1: 'EU Nordic & East',
  euw1: 'EU West',
  jp1: 'Japan',
  kr: 'Korea',
  la1: 'Latin America North',
  la2: 'Latin America South',
  me1: 'Middle East',
  na1: 'North America',
  oc1: 'Oceania',
  ru: 'Russia',
  sg2: 'Singapore',
  tr1: 'Turkey',
  tw2: 'Taiwan',
  vn2: 'Vietnam',
}
