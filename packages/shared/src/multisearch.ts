/**
 * Parsing for the op.gg multisearch import (matchdays §5).
 *
 * Two entry points, one normalisation: `parseMultisearch` for the URL a member pastes,
 * `parseAccountList` for a plain list of `Name#TAG` lines (what people have after asking
 * in Discord). Both return `{ platformHint, accounts, warnings }` or `{ error }` — warnings,
 * never silent repair (§5.2).
 */

export interface MultisearchAccount {
  gameName: string
  tagLine: string
}

export type MultisearchResult =
  | {
      platformHint: string | null
      accounts: MultisearchAccount[]
      warnings: string[]
    }
  | { error: string }

const MAX_ACCOUNTS = 10
const MIN_ACCOUNTS = 5
const MAX_WARN_ACCOUNTS = 8

/** Form-decode: `+` is a space, `%23`/`%2C` are escapes. `+` must go before decodeURIComponent. */
function formDecode(s: string): string {
  return decodeURIComponent(s.replace(/\+/g, ' '))
}

function normalise(raw: string): MultisearchAccount | null {
  const entry = raw.trim()
  if (entry === '') return null
  const hash = entry.lastIndexOf('#')
  if (hash <= 0 || hash === entry.length - 1) return null
  return {
    gameName: entry.slice(0, hash).trim(),
    tagLine: entry.slice(hash + 1).trim(),
  }
}

function collect(rawEntries: string[]): {
  accounts: MultisearchAccount[]
  warnings: string[]
} {
  const warnings: string[] = []
  const accounts: MultisearchAccount[] = []
  const seen = new Set<string>()

  for (const raw of rawEntries) {
    const entry = raw.trim()
    if (entry === '') continue
    const account = normalise(entry)
    if (account === null) {
      warnings.push(
        `"${entry}" has no #tag — imported without a tag line is not possible, skipped.`,
      )
      continue
    }
    const key = `${account.gameName.toLowerCase()}#${account.tagLine.toLowerCase()}`
    if (seen.has(key)) {
      warnings.push(`Duplicate account: ${account.gameName}#${account.tagLine}.`)
      continue
    }
    seen.add(key)
    accounts.push(account)
  }

  if (accounts.length > MAX_ACCOUNTS) {
    warnings.push(
      `More than ${MAX_ACCOUNTS} accounts — only the first ${MAX_ACCOUNTS} were imported.`,
    )
    accounts.length = MAX_ACCOUNTS
  }
  if (accounts.length < MIN_ACCOUNTS) {
    warnings.push(`Only ${accounts.length} account(s) found — a full roster has 5.`)
  } else if (accounts.length > MAX_WARN_ACCOUNTS) {
    warnings.push(`${accounts.length} accounts — more than a starting five plus subs?`)
  }

  return { accounts, warnings }
}

/**
 * Parse an op.gg multisearch URL. Structure is for us, fidelity is for them (§5.1):
 * the caller stores the pasted string verbatim and only uses `accounts` for previews and links.
 */
export function parseMultisearch(url: string): MultisearchResult {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return { error: 'That is not a valid URL.' }
  }

  const host = parsed.hostname.replace(/^www\./, '')
  if (host !== 'op.gg' && host !== 'play.op.gg' && !host.endsWith('.op.gg')) {
    return { error: `Not an op.gg URL (found "${host}").` }
  }
  if (!parsed.pathname.includes('/multisearch')) {
    return { error: 'That is not an op.gg multisearch URL.' }
  }

  const rawSummoners = parsed.searchParams.get('summoners')
  if (rawSummoners === null || rawSummoners.trim() === '') {
    return { error: 'The URL has no summoners parameter.' }
  }

  const warnings: string[] = []
  // A raw `#` starts the fragment: everything after it is never sent to the server and
  // may already be truncated. Say so instead of importing four players and one mystery.
  if (url.includes('#')) {
    warnings.push(
      'The pasted URL contains a raw "#" — in a URL that starts the fragment, so the link may be truncated. Re-copy it with %23.',
    )
  }

  // The shard segment is the path part right after /multisearch/, e.g. /de/lol/multisearch/euw2.
  const segments = parsed.pathname.split('/').filter((s) => s !== '')
  const msIndex = segments.indexOf('multisearch')
  let platformHint: string | null = null
  const candidate: string | undefined = msIndex === -1 ? undefined : segments[msIndex + 1]
  if (candidate !== undefined) {
    // A locale or fixed segment is not a shard; shards look like euw, euw2, na1, br…
    if (/^[a-z]{2,4}\d?$/i.test(candidate)) platformHint = candidate.toLowerCase()
  }

  const { accounts, warnings: accountWarnings } = collect(formDecode(rawSummoners).split(','))

  return { platformHint, accounts, warnings: [...warnings, ...accountWarnings] }
}

/**
 * Parse a plain list of `Name#TAG` entries — newline- or comma-separated, as people paste
 * them from Discord. No platform hint: a list carries no shard.
 */
export function parseAccountList(text: string): MultisearchResult {
  const trimmed = text.trim()
  if (trimmed === '') return { error: 'No accounts given.' }

  const entries = trimmed.split(/[\n,]/)
  const { accounts, warnings } = collect(entries)
  if (accounts.length === 0) return { error: 'No valid Name#TAG entries found.' }

  return { platformHint: null, accounts, warnings }
}
