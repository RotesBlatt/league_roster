import type { ChampionsDto } from '@lol/api/schema-types'
import { getLocale, type Locale } from '@paraglide/runtime.js'
import { formatDate } from '../i18n/format.ts'

/**
 * What the header says about the champion cache (hexserve-champion-data.md §5).
 *
 * Two deliberate choices:
 *
 * - **Absolute dates, no `now`.** The chip states facts about the dump ("patch 16.23.1, published
 *   19.11."), not facts about the page ("loaded 5 minutes ago"). A relative label needs a clock, a
 *   rerender timer and a decision about what "checked" means — and it would still be a guess.
 * - **A timezone parameter.** `de-DE` numeric formatting is what the team reads, but the zone is
 *   injected so a test is deterministic and a caller can later show the team's clock instead of the
 *   viewer's. Production passes nothing and gets local time.
 */

export type PatchStatusView =
  | { kind: 'empty' }
  | {
      kind: 'patch'
      /** `previous` means the labels are real but not the newest patch — say so, do not hide it. */
      tone: 'current' | 'previous'
      text: string
      tooltip: string
    }

/** "19/11" (en) / "19.11." (de) — the locale's own short date. */
function shortDate(ms: number, locale: Locale, timeZone?: string): string {
  return formatDate(ms, locale, { day: '2-digit', month: '2-digit', timeZone })
}

/** "19/11/2026, 18:40" (en) / "19.11.2026, 18:40" (de) */
function exactTime(ms: number, locale: Locale, timeZone?: string): string {
  return formatDate(ms, locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  })
}

export function patchStatusView(
  dto: ChampionsDto,
  locale: Locale = getLocale(),
  timeZone?: string,
): PatchStatusView {
  if (dto.patch === null) return { kind: 'empty' }

  const tone = dto.state === 'current' ? 'current' : 'previous'
  const text = [
    `Patch ${dto.patch}`,
    dto.patchPublishedAt === null ? null : shortDate(dto.patchPublishedAt, locale, timeZone),
    // the patch label alone would read identically one patch behind; the reader is allowed to know
    tone === 'previous' ? 'stale' : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ')

  const tooltip = [
    dto.patchPublishedAt === null
      ? null
      : `published ${exactTime(dto.patchPublishedAt, locale, timeZone)}`,
    dto.fetchedAt === null ? null : `fetched ${exactTime(dto.fetchedAt, locale, timeZone)}`,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ')

  return { kind: 'patch', tone, text, tooltip }
}
