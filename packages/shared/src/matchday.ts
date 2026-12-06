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
