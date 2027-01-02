import type { Platform, PoolKind, Role } from '@lol/shared'
import { m } from '@paraglide/messages.js'
import { getLocale, type Locale } from '@paraglide/runtime.js'

/**
 * Display labels for the shared enums (i18n.md §2b). The enums live in `packages/shared` because
 * the API reads them; the words that render them live here because only the web shows them. Each
 * label is a Paraglide message call, so the locale is an argument that defaults to the reader's
 * locale — never a literal in the caller.
 */

/** `Top` / `Jungle` / `Mid` / `ADC` / `Support` — the position's name in the reader's locale. */
export function roleLabel(role: Role, locale: Locale = getLocale()): string {
  switch (role) {
    case 'TOP':
      return m.role_top({}, { locale })
    case 'JGL':
      return m.role_jgl({}, { locale })
    case 'MID':
      return m.role_mid({}, { locale })
    case 'ADC':
      return m.role_adc({}, { locale })
    case 'SUP':
      return m.role_sup({}, { locale })
  }
}

/** `Main` / `Situational` / `Blind-pickable` / `Learning` — the pool band's name. */
export function poolKindLabel(kind: PoolKind, locale: Locale = getLocale()): string {
  switch (kind) {
    case 'main':
      return m.pool_kind_main({}, { locale })
    case 'situational':
      return m.pool_kind_situational({}, { locale })
    case 'blind':
      return m.pool_kind_blind({}, { locale })
    case 'wip':
      return m.pool_kind_wip({}, { locale })
  }
}

/** The Riot platform's region name in the reader's locale. */
export function platformLabel(platform: Platform, locale: Locale = getLocale()): string {
  switch (platform) {
    case 'br1':
      return m.platform_br1({}, { locale })
    case 'eun1':
      return m.platform_eun1({}, { locale })
    case 'euw1':
      return m.platform_euw1({}, { locale })
    case 'jp1':
      return m.platform_jp1({}, { locale })
    case 'kr':
      return m.platform_kr({}, { locale })
    case 'la1':
      return m.platform_la1({}, { locale })
    case 'la2':
      return m.platform_la2({}, { locale })
    case 'me1':
      return m.platform_me1({}, { locale })
    case 'na1':
      return m.platform_na1({}, { locale })
    case 'oc1':
      return m.platform_oc1({}, { locale })
    case 'ru':
      return m.platform_ru({}, { locale })
    case 'sg2':
      return m.platform_sg2({}, { locale })
    case 'tr1':
      return m.platform_tr1({}, { locale })
    case 'tw2':
      return m.platform_tw2({}, { locale })
    case 'vn2':
      return m.platform_vn2({}, { locale })
  }
}
