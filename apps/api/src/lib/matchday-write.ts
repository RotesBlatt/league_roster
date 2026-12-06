import { MATCHDAY_TYPES, type MatchdayType } from '@lol/shared'
import { and, eq, type SQLWrapper, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { matchdays, matchGames, opponents } from '../db/schema.ts'
import type { TeamRow } from './teams.ts'

/**
 * Creating a matchday (matchdays.md §3, §4, §12). The rules live here, not in the handler: the
 * route only decides status codes.
 *
 * Two things this owns that the handler must not forget:
 *   - the opponent is **upserted by name**, case-insensitively per team (§3): two members creating
 *     a matchday against "Anes" and "anes " in the same evening is the expected case, not the edge;
 *   - the game rows **exist as soon as the matchday does** (§4): that is what renders the Games
 *     table, and their `result` stays NULL until play time.
 */

const BEST_OF = [1, 2, 3, 4, 5, 7]
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_TEXT = 2000

/**
 * The one fold that decides "same opponent" (§3): case and *surrounding whitespace*. Two members
 * typing "Anes" and "anes " in the same evening is the expected case, not the edge.
 *
 * The expression is duplicated in the unique index `opponent_teamId_name_lower_idx` on purpose:
 * the index is what stops a race, the code is what avoids one. They must agree or the recovery below
 * looks up a name the index did not enforce — which is exactly the bug this replaced (the index
 * folded case only, so a lost insert could not be recovered at all).
 */
const WHITESPACE = ' \t\n\r'
const opponentKey = (name: string | SQLWrapper) => sql`lower(btrim(${name}, ${WHITESPACE}))`

export interface MatchdayInput {
  opponentName: string
  type: MatchdayType
  typeLabel: string | null
  playDate: string
  startMinute: number
  bestOf: number
  multisearchUrl: string | null
  draftUrl: string | null
  note: string | null
}

export type ValidateResult = { ok: true; value: MatchdayInput } | { ok: false; message: string }

const str = (body: Record<string, unknown>, key: string): string | null => {
  const v = body[key]
  return typeof v === 'string' ? v : null
}

/** Reports **every** problem at once, like `validateManualMatch` does for hand entry. */
export function validateMatchdayBody(body: unknown): ValidateResult {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, message: 'A JSON body is required.' }
  }
  const b = body as Record<string, unknown>
  const problems: string[] = []

  const opponentName = (str(b, 'opponentName') ?? '').trim()
  if (opponentName === '') problems.push('An opponent name is required.')
  if (opponentName.length > MAX_TEXT) problems.push('The opponent name is too long.')

  const type = str(b, 'type')
  if (type === null || !MATCHDAY_TYPES.includes(type as MatchdayType)) {
    problems.push(`type must be one of ${MATCHDAY_TYPES.join(', ')}.`)
  }

  const typeLabel = str(b, 'typeLabel')?.trim() ?? null
  if (type === 'other' && (typeLabel === null || typeLabel === '')) {
    problems.push('type "other" needs a typeLabel — name the competition.')
  }

  const playDate = str(b, 'playDate') ?? ''
  if (!DATE_PATTERN.test(playDate)) {
    problems.push('playDate must be a date, YYYY-MM-DD.')
  }

  const startMinute = b['startMinute']
  if (
    typeof startMinute !== 'number' ||
    !Number.isInteger(startMinute) ||
    startMinute < 0 ||
    startMinute > 1440
  ) {
    problems.push('startMinute must be a whole minute of the day, 0–1440.')
  }

  const bestOf = b['bestOf']
  if (typeof bestOf !== 'number' || !BEST_OF.includes(bestOf)) {
    problems.push(`bestOf must be one of ${BEST_OF.join(', ')}.`)
  }

  for (const key of ['multisearchUrl', 'draftUrl', 'note'] as const) {
    const v = b[key]
    if (v !== undefined && v !== null && typeof v !== 'string') {
      problems.push(`${key} must be a string or null.`)
    }
    if (typeof v === 'string' && v.length > MAX_TEXT) {
      problems.push(`${key} is too long.`)
    }
  }

  if (problems.length > 0) return { ok: false, message: problems.join(' ') }

  return {
    ok: true,
    value: {
      opponentName,
      type: type as MatchdayType,
      typeLabel,
      playDate,
      startMinute: startMinute as number,
      bestOf: bestOf as number,
      multisearchUrl: str(b, 'multisearchUrl'),
      draftUrl: str(b, 'draftUrl'),
      note: str(b, 'note'),
    },
  }
}

export type CreateMatchdayResult =
  | { ok: true; matchdayId: string }
  | { ok: false; status: 400; message: string }

/**
 * Upsert + insert + game rows, in one function so the handler stays a status-code decision.
 * `teamId` comes from the session's membership, never from the body (§12).
 */
export async function createMatchday(
  db: Db,
  input: { team: TeamRow; createdBy: string; value: MatchdayInput },
): Promise<CreateMatchdayResult> {
  const { team, createdBy, value } = input
  const now = new Date()

  // §3: "Anes" and "anes " are one team. One call owns it, so this stays a status-code decision.
  const opponent = await upsertOpponent(db, team.id, value.opponentName, now)

  const matchdayId = crypto.randomUUID()
  await db.insert(matchdays).values({
    id: matchdayId,
    teamId: team.id,
    opponentId: opponent.id,
    type: value.type,
    typeLabel: value.typeLabel,
    playDate: value.playDate,
    startMinute: value.startMinute,
    bestOf: value.bestOf,
    status: 'scheduled',
    multisearchUrl: value.multisearchUrl,
    draftUrl: value.draftUrl,
    note: value.note,
    createdBy,
    createdAt: now,
    updatedAt: now,
  })

  // §4: rows exist as soon as the matchday does; `result` is filled at play time.
  await db.insert(matchGames).values(
    Array.from({ length: value.bestOf }, (_, i) => ({
      id: crypto.randomUUID(),
      matchId: matchdayId,
      idx: i + 1,
      result: null,
      side: null,
      resultSource: 'manual' as const,
    })),
  )

  return { ok: true, matchdayId }
}

/**
 * Find-or-create by the §3 fold, insert first.
 *
 * Insert-first is the point, not a style choice. With select-then-insert the recovery is reachable
 * only by losing a genuine race, so no test ever exercises it — and the recovery that shipped
 * before this one read "the first row of this team", i.e. sometimes a different opponent. Routing
 * every duplicate through `onConflictDoNothing` puts that branch on the normal path, where
 * `matchdays.test.ts` pins it.
 *
 * `onConflictDoNothing` carries no target: a fresh uuid cannot collide on the primary key, so the
 * only constraint it can hit is the folded-name index.
 */
export async function upsertOpponent(
  db: Db,
  teamId: string,
  rawName: string,
  now: Date,
): Promise<{ id: string }> {
  const name = rawName.trim()

  const [inserted] = await db
    .insert(opponents)
    .values({ id: crypto.randomUUID(), teamId, name, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: opponents.id })
  if (inserted) return inserted

  const [existing] = await db
    .select({ id: opponents.id })
    .from(opponents)
    .where(
      and(eq(opponents.teamId, teamId), sql`${opponentKey(opponents.name)} = ${opponentKey(name)}`),
    )
    .limit(1)

  // Unreachable while the index and `opponentKey` agree; loud instead of binding the wrong opponent.
  if (!existing) throw new Error(`opponent "${name}" was reported as a duplicate and not found`)
  return existing
}
