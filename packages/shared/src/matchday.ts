/**
 * The matchdays vocabulary (matchdays.md §3, §16) — names only, no rules.
 *
 * Same contract as `match.ts`: these arrays generate the schema's CHECK constraints in
 * `apps/api/src/db/schema.ts`, so the exact spelling is the contract. Typing a value out a second
 * time is the duplication trap B2 already bit us with.
 *
 * Naming discipline (§16): `result` is a *game* (win/loss — games cannot draw), `outcome` is a
 * *match* (win/draw/loss — a Bo2 can end 1:1). Two words, deliberately different.
 */

/** The competition a matchday belongs to. `other` needs a `typeLabel` — leagues come and go. */
export const MATCHDAY_TYPES = ['scrim', 'ace_league', 'prime_league', 'other'] as const
export type MatchdayType = (typeof MATCHDAY_TYPES)[number]

/** Lifecycle of a matchday row. `scheduled` and `played` are both "live"; `archived` is frozen. */
export const MATCHDAY_STATUSES = ['scheduled', 'played', 'archived'] as const
export type MatchdayStatus = (typeof MATCHDAY_STATUSES)[number]

/** A single game's result. NULL means "not recorded yet" — distinct from any value here. */
export const GAME_RESULTS = ['win', 'loss'] as const
export type GameResult = (typeof GAME_RESULTS)[number]

/** Words, not Riot's 100/200 (§16): the mapper belongs to match-history, not this column. */
export const GAME_SIDES = ['blue', 'red'] as const
export type GameSide = (typeof GAME_SIDES)[number]

/** Who typed a result: `manual` is the normal case and stays the default forever (§2.1). */
export const RESULT_SOURCES = ['manual', 'riot'] as const
export type ResultSource = (typeof RESULT_SOURCES)[number]

/** What an enemy row is. A coach may have no account (§6.1); players must. */
export const ENEMY_KINDS = ['player', 'sub', 'coach'] as const
export type EnemyKind = (typeof ENEMY_KINDS)[number]

/**
 * Who may touch a matchday (§12). The split is at *destructive*, not at *create*: adding is cheap
 * to undo (delete your own row), and deleting a three-game scrim with VOD links is not. So creation
 * is open to every member and deletion is owned by the creator or a captain.
 *
 * Pure and shared because the SPA asks the same question to decide which buttons to render — a
 * second copy of the rule in the UI is how "the button exists but 403s" happens.
 */

export interface MatchdayOwnership {
  /** the session's user */
  userId: string
  /** the row's `createdBy` — set-null when that person left (§3) */
  createdBy: string | null
  isCaptain: boolean
}

/** Delete, archive and unarchive. Also the authority to change `status` at all. */
export function canDeleteMatchday({ userId, createdBy, isCaptain }: MatchdayOwnership): boolean {
  return isCaptain || (createdBy !== null && createdBy === userId)
}

/**
 * Edit metadata, names, URLs, notes and enemy roles. Any member — the captain is not the team's
 * scheduler (§12) — **except** on an archived matchday, which is frozen for everyone: a captain
 * unarchives it first, then edits, then archives it again.
 */
export function canEditMatchday({
  status,
}: MatchdayOwnership & { status: MatchdayStatus }): boolean {
  return status !== 'archived'
}
