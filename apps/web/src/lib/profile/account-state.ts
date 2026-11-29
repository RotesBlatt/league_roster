/**
 * What an account row says when Riot could not read it, or repaired it (B3).
 *
 * Both states are plain functions here for the same reason the rank rules are: the profile and the
 * roster show the same account in two places, and a sentence that exists twice drifts. The
 * components only decide *where* it goes.
 */

/** The sentence the profile alert uses; the badge tooltip reuses it, so the two cannot disagree. */
export const UNREADABLE_NOTICE =
  'Riot can no longer read this account. Remove it here and add it again.'

/**
 * "re-resolved 29 Nov 2026".
 *
 * UTC on purpose: the stamp is a server event, and a viewer in another zone must not see it move by
 * a day. Month names are `en-GB` like the rest of the app's badge copy.
 */
export function reResolvedLabel(ms: number): string {
  const date = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(ms)

  return `re-resolved ${date}`
}

/** `Name#Tag` — the label a player recognises, without repeating the format in every component. */
export function accountLabel(account: { gameName: string; tagLine: string }): string {
  return `${account.gameName}#${account.tagLine}`
}

/** Only the accounts worth an alert, in list order. Empty is the healthy case. */
export function unreadableAccounts<T extends { unreadable: boolean }>(accounts: readonly T[]): T[] {
  return accounts.filter((account) => account.unreadable)
}
