/**
 * Postgres error introspection. Needed because a unique index is a *rule*, and a route should
 * answer it with a sentence instead of letting it become a 500.
 *
 * Drizzle wraps query failures in its own error and keeps the pg one on `cause` (sometimes two
 * hops down), so a plain `error.code` check silently never matches.
 */
const UNIQUE_VIOLATION = '23505'

type ErrorLike = Record<string, unknown>

/** Walks the `cause` chain and hands each object to `visit` until one returns a value. */
function findInChain(
  error: unknown,
  visit: (candidate: ErrorLike) => string | undefined,
): string | undefined {
  let current: unknown = error
  for (let depth = 0; depth < 5; depth += 1) {
    if (!current || typeof current !== 'object') return undefined
    const found = visit(current as ErrorLike)
    if (found !== undefined) return found
    current = (current as { cause?: unknown }).cause
  }
  return undefined
}

/**
 * A unique violation's constraint name; `''` when the index is anonymous.
 *
 * `constraint_name` is what **postgres.js** puts on the error — verified against the driver, not
 * assumed (`constraint` is the node-postgres spelling and is simply absent here).
 */
function constraintName(candidate: ErrorLike): string | undefined {
  if (candidate.code !== UNIQUE_VIOLATION) return undefined
  const name = candidate.constraint_name ?? candidate.constraint
  return typeof name === 'string' ? name : ''
}

/**
 * The violated constraint's name when this is a unique violation, otherwise null.
 */
export function uniqueViolation(error: unknown): string | null {
  return findInChain(error, constraintName) ?? null
}

/**
 * SQLSTATE class **23**: integrity constraint violation — `23505` unique, `23514` check, `23502` not
 * null, `23503` foreign key. Together they mean one thing: *the row does not fit the schema*.
 */
const INTEGRITY_CLASS = '23'

const sqlState = (candidate: ErrorLike): string | undefined =>
  typeof candidate.code === 'string' ? candidate.code : undefined

/**
 * Whether this failure says "the data does not fit" rather than "the database is unavailable"
 * (match-history.md §6, B4).
 *
 * The distinction decides whether a game is skipped or the walk stops. A payload Riot sent that our
 * columns cannot hold is that game's problem — record it and carry on. A dropped connection or a
 * cancelled query is ours: skipping on those would quietly lose every game until someone noticed.
 *
 * Same `cause`-chain walk as `uniqueViolation`, because drizzle wraps driver errors and the code
 * lives two hops down.
 */
export function isIntegrityViolation(error: unknown): boolean {
  const code = findInChain(error, sqlState)
  return code !== undefined && code.startsWith(INTEGRITY_CLASS)
}
