/**
 * Third-party URLs (matchdays.md §8.1, §8.3). Every one lives here and nowhere else — the only
 * defence against a site changing its path is that the path is written once.
 *
 * Shapes verified 2026-12 (op.gg's `llms.txt`, deeplol's own profile pages):
 *   op.gg    https://op.gg/lol/summoners/{region}/{gameName}-{tagline}
 *   deeplol  https://www.deeplol.gg/summoner/{region}/{gameName}-{tagline}
 * Both take the Riot ID with `-` in place of `#`; a space is `%20`.
 */

/**
 * Our platform codes (`euw1`, `la2`, …) are Riot *host* names; the sites use their own slugs
 * (`euw`, `las`, …). `eun1 → eune` and `la1 → lan` are why this is a table rather than
 * `platform.replace(/\d$/, '')` — that would build ten broken links, which §5.2 warns about.
 */
const REGION_SLUGS: Record<string, string> = {
  br1: 'br',
  eun1: 'eune',
  euw1: 'euw',
  jp1: 'jp',
  kr: 'kr',
  la1: 'lan',
  la2: 'las',
  me1: 'me',
  na1: 'na',
  oc1: 'oce',
  ru: 'ru',
  sg2: 'sg',
  tr1: 'tr',
  tw2: 'tw',
  vn2: 'vn',
}

/** The region slug both sites use, or null when this is not a platform we know. */
export function opggRegion(platform: string): string | null {
  return REGION_SLUGS[platform] ?? null
}

export interface ProfileLinkContext {
  platform: string
  /** NULL only for a coach (§6.1) — such a row renders no link, not a broken one */
  gameName: string | null
  tagLine: string | null
}

export interface EnemyProfileLinks {
  opgg: string | null
  deeplol: string | null
}

/**
 * The two per-player links (§8.1). Nulls, never a guess: a coach has no account and an unknown
 * platform has no slug, and a dead link in a scouting panel is worse than no link.
 */
export function buildEnemyProfileLinks(context: ProfileLinkContext): EnemyProfileLinks {
  const region = opggRegion(context.platform)
  const { gameName, tagLine } = context
  if (region === null || gameName === null || tagLine === null) {
    return { opgg: null, deeplol: null }
  }

  // one path segment: `name-tag`, each half encoded (a space is %20, a `#` is %23)
  const id = `${encodeURIComponent(gameName)}-${encodeURIComponent(tagLine)}`
  return {
    opgg: `https://op.gg/lol/summoners/${region}/${id}`,
    deeplol: `https://www.deeplol.gg/summoner/${region}/${id}`,
  }
}

/** The hosts where a `t=` second-offset is meaningful (§8.3). */
const TIMESTAMP_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'])

/**
 * "Watch this moment" (§8.3): append `?t=` for a YouTube link, so a timestamped note is one tap.
 *
 * Anything else comes back **unchanged** — never mangled to be clever — and so does a nonsense
 * offset. An existing `t` is replaced rather than duplicated.
 */
export function withTimestamp(url: string, seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return url

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return url
  }

  const host = parsed.hostname.replace(/^www\./, '')
  if (!TIMESTAMP_HOSTS.has(host)) return url

  parsed.searchParams.set('t', String(Math.floor(seconds)))
  return parsed.toString()
}

export interface TeamMultisearchContext {
  platform: string
  /** the roster's accounts; a member without a Riot ID is simply skipped */
  accounts: { gameName: string | null; tagLine: string | null }[]
}

/**
 * Our own team's op.gg multisearch link (§8.1's sibling): one click to see the whole roster.
 *
 * Shape verified 2026-12: `https://www.op.gg/multisearch/{region}?summoners={Name%23TAG,…}`.
 * It is **built** rather than pasted because we own these Riot IDs — unlike an opponent's link, which
 * is stored verbatim because it is a third party's string (§5.1). The region comes from the same
 * `opggRegion` table as the enemy links, so a platform we do not know yields no link instead of a
 * guessed slug.
 */
export function buildMultisearchUrl(context: TeamMultisearchContext): string | null {
  const region = opggRegion(context.platform)
  if (region === null) return null

  const ids = context.accounts
    .filter(
      (account): account is { gameName: string; tagLine: string } =>
        account.gameName !== null && account.tagLine !== null,
    )
    .map(
      (account) =>
        `${encodeURIComponent(account.gameName)}%23${encodeURIComponent(account.tagLine)}`,
    )

  if (ids.length === 0) return null
  return `https://www.op.gg/multisearch/${region}?summoners=${ids.join('%2C')}`
}
