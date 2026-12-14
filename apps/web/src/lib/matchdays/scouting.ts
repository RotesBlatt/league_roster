import {
  type EnemyKind,
  type MultisearchResult,
  parseAccountList,
  parseMultisearch,
  type Role,
} from '@lol/shared'

/**
 * The enemy roster's editing rules (matchdays.md §5.2, §5.3, §5.4, §6).
 *
 * Two of them cannot be expressed by a bare select: a coach has **no position** (§6.1), and a person
 * with a position is not a coach — so the two fields move each other. That is a rule, not UI wiring,
 * which is why it lives here and is unit tested instead of sitting in an `onChange` handler.
 */

export interface EnemyState {
  position: Role | null
  kind: EnemyKind
  ignored: boolean
}

export interface EnemyChange {
  next: EnemyState
  /** only the fields that actually differ — an empty patch means "send nothing" */
  patch: Partial<EnemyState>
}

/**
 * Apply one edit and return both the next state and the minimal patch.
 *
 * - `coach` clears the position, and both fields travel together so the database's CHECK never sees
 *   a coach with a role (the route would answer 400 otherwise);
 * - a position on a coach makes them a **sub** — the honest reading of "this person has a lane"
 *   without claiming they are one of the five starting players;
 * - anything unchanged is not sent, so a no-op tap costs no request.
 */
export function applyEnemyChange(state: EnemyState, change: Partial<EnemyState>): EnemyChange {
  const next: EnemyState = { ...state, ...change }

  if (change.kind !== undefined) {
    // the user picked a kind: "coach" means the position goes, and both travel together so the
    // database's CHECK never sees a coach with a role (the route would answer 400 otherwise)
    if (next.kind === 'coach') next.position = null
  } else if (next.position !== null && state.kind === 'coach') {
    // a position on a coach is a lane claim: a **sub** is the honest reading, without claiming they
    // are one of the five starting players
    next.kind = 'sub'
  }

  const patch: Partial<EnemyState> = {}
  for (const key of ['position', 'kind', 'ignored'] as const) {
    if (next[key] !== state[key]) Object.assign(patch, { [key]: next[key] })
  }

  return { next, patch }
}

/**
 * One input for both things people paste (§5.2, §17.3): an op.gg multisearch URL, or a plain list of
 * `Name#TAG` lines as it arrives from Discord. The shared parser does the work — the same function
 * the API runs on save, so the preview cannot promise something the import will refuse.
 */
export function parseImportInput(text: string): MultisearchResult {
  const trimmed = text.trim()
  return /^https?:\/\//i.test(trimmed) ? parseMultisearch(trimmed) : parseAccountList(trimmed)
}
