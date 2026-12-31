import type { PoolKind, Role } from '@lol/shared'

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
