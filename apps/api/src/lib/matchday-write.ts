import {
  canDeleteMatchday,
  canEditMatchday,
  GAME_RESULTS,
  GAME_SIDES,
  type GameResult,
  type GameSide,
  MATCHDAY_STATUSES,
  MATCHDAY_TYPES,
  type MatchdayOwnership,
  type MatchdayStatus,
  type MatchdayType,
} from '@lol/shared'
import { and, eq, type SQLWrapper, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import {
  type MatchdayRow,
  type MatchGameRow,
  matchdays,
  matchGames,
  opponents,
} from '../db/schema.ts'
import { uniqueViolation } from './pg-errors.ts'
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

  /**
   * §19 #8: a link pasted at create time lands on the **opponent** too, exactly like the import
   * route (§9) — it is knowledge about the team, not about one evening, and the newest paste wins.
   * No link leaves the stored one alone, so a create without a field never blanks it.
   */
  const link = value.multisearchUrl?.trim()
  if (link) {
    await db.update(opponents).set({ multisearchUrl: link }).where(eq(opponents.id, opponent.id))
  }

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

// ---------------------------------------------------------------------------------------------
// Games: recording a result, and adding one row beyond `bestOf` (§2.1, §4, §12)
// ---------------------------------------------------------------------------------------------

/**
 * The one archived check every writer shares (§12): archiving freezes the matchday for members
 * until a captain unlocks it. Returns the sentence to answer with, or `null` when the write is
 * allowed. The rule itself is `@lol/shared`'s — the SPA asks the same question to disable controls.
 */
export const ARCHIVED_MATCHDAY_MESSAGE =
  'This matchday is archived — a captain has to unlock it first.'

export function editRefusal(
  matchday: { status: MatchdayStatus },
  ownership: MatchdayOwnership,
): string | null {
  return canEditMatchday({ ...ownership, status: matchday.status })
    ? null
    : ARCHIVED_MATCHDAY_MESSAGE
}

/** The columns a `PATCH …/games/:gameId` may touch. `undefined` = omitted (`null` = clear). */
export interface GamePatchInput {
  result?: GameResult | null
  side?: GameSide | null
  vodUrl?: string | null
  vodNote?: string | null
}

const PATCHABLE = ['result', 'side', 'vodUrl', 'vodNote'] as const

type ValidatedGame =
  | { ok: true; value: GamePatchInput }
  | { ok: false; status: 400; message: string }

/**
 * Validated here rather than in an Elysia schema, for the reason `matches.ts` gives for its manual
 * form: a PATCH of `{ side: null }` has to distinguish *omitted* from *cleared*, and a schema that
 * reports one message per field cannot say which of the two went wrong. Reports every problem at once.
 *
 * `result` is win/loss and nothing else (§16): games cannot draw, only matches can.
 */
export function validateGamePatch(body: unknown): ValidatedGame {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, status: 400, message: 'A JSON body is required.' }
  }
  const b = body as Record<string, unknown>
  const problems: string[] = []
  const value: GamePatchInput = {}

  if ('result' in b) {
    const result = b['result']
    if (result !== null && !GAME_RESULTS.includes(result as GameResult)) {
      problems.push(`result must be one of ${GAME_RESULTS.join(', ')}, or null.`)
    } else {
      value.result = result as GameResult | null
    }
  }

  if ('side' in b) {
    const side = b['side']
    if (side !== null && !GAME_SIDES.includes(side as GameSide)) {
      problems.push(`side must be one of ${GAME_SIDES.join(', ')}, or null.`)
    } else {
      value.side = side as GameSide | null
    }
  }

  for (const key of ['vodUrl', 'vodNote'] as const) {
    const v = b[key]
    if (!(key in b)) continue
    if (v !== null && typeof v !== 'string') {
      problems.push(`${key} must be a string or null.`)
    } else if (typeof v === 'string' && v.length > MAX_TEXT) {
      problems.push(`${key} is too long.`)
    } else {
      // a blank field means "no link" — stored as NULL, never as an empty string
      value[key] = typeof v === 'string' && v.trim() !== '' ? v.trim() : null
    }
  }

  if (problems.length > 0) return { ok: false, status: 400, message: problems.join(' ') }
  return { ok: true, value }
}

export type RecordGameResult =
  | { ok: true; game: MatchGameRow }
  | { ok: false; status: 400 | 403 | 404; message: string }

/**
 * One game's result, side, VOD and note (§2.1). Any member records (§12): this happens at 23:40 on
 * a phone, and a captain-only guard means it never gets recorded.
 *
 * The `recordedBy`/`recordedAt` pair is written on every change, including a clear: the record is
 * the team's own claim, so a wrong score on the archive page has a person to ask (§2.1).
 * `resultSource` stays `manual` — the `riot` override belongs to match-history, not here.
 */
export async function recordGame(
  db: Db,
  input: {
    teamId: string
    matchdayId: string
    gameId: string
    recordedBy: string
    isCaptain: boolean
    patch: GamePatchInput
  },
): Promise<RecordGameResult> {
  const { teamId, matchdayId, gameId, recordedBy, isCaptain, patch } = input

  const [matchday] = await db
    .select({ id: matchdays.id, status: matchdays.status })
    .from(matchdays)
    .where(and(eq(matchdays.id, matchdayId), eq(matchdays.teamId, teamId)))
  // another team's id is *absent*, not forbidden: do not confirm existence (§12)
  if (!matchday) return { ok: false, status: 404, message: 'No such matchday.' }

  const refusal = editRefusal(matchday, { userId: recordedBy, createdBy: null, isCaptain })
  if (refusal) return { ok: false, status: 403, message: refusal }

  const [game] = await db
    .select({ id: matchGames.id })
    .from(matchGames)
    .where(and(eq(matchGames.id, gameId), eq(matchGames.matchId, matchday.id)))
  if (!game) return { ok: false, status: 404, message: 'No such game on this matchday.' }

  const now = new Date()
  const set: Partial<typeof matchGames.$inferInsert> = {
    recordedBy,
    recordedAt: now,
  }
  for (const key of PATCHABLE) {
    if (key in patch) Object.assign(set, { [key]: patch[key] })
  }

  const [updated] = await db
    .update(matchGames)
    .set(set)
    .where(eq(matchGames.id, game.id))
    .returning()

  // §12: "last edited by…" is a matchday-level statement, so its stamp moves with any game edit
  await db.update(matchdays).set({ updatedAt: now }).where(eq(matchdays.id, matchday.id))

  return { ok: true, game: updated! }
}

export type AddGameResult =
  | { ok: true; idx: number }
  | { ok: false; status: 400 | 403 | 404 | 409; message: string }

/**
 * Append one game row (§4): `bestOf` was typed wrong, or the series ran longer. Fewer games than
 * `bestOf` is legal too, so nothing here forces a full set.
 *
 * Two people adding the same game at once collide on `UNIQUE (matchId, idx)`; the loser gets a 409
 * and reloads (§12). That is the desired outcome — no client-side coordination needed.
 */
export async function addGame(
  db: Db,
  input: { teamId: string; userId: string; isCaptain: boolean; matchdayId: string; idx?: unknown },
): Promise<AddGameResult> {
  const { teamId, userId, isCaptain, matchdayId, idx } = input

  if (idx !== undefined && (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 1)) {
    return { ok: false, status: 400, message: 'idx must be a whole number from 1.' }
  }

  const [matchday] = await db
    .select({ id: matchdays.id, status: matchdays.status })
    .from(matchdays)
    .where(and(eq(matchdays.id, matchdayId), eq(matchdays.teamId, teamId)))
  if (!matchday) return { ok: false, status: 404, message: 'No such matchday.' }

  const refusal = editRefusal(matchday, { userId, createdBy: null, isCaptain })
  if (refusal) return { ok: false, status: 403, message: refusal }

  let next = idx as number | undefined
  if (next === undefined) {
    const games = await db
      .select({ idx: matchGames.idx })
      .from(matchGames)
      .where(eq(matchGames.matchId, matchday.id))
    next = games.reduce((max, game) => Math.max(max, game.idx), 0) + 1
  }

  try {
    await db.insert(matchGames).values({
      id: crypto.randomUUID(),
      matchId: matchday.id,
      idx: next,
      result: null,
      side: null,
      resultSource: 'manual',
    })
  } catch (error) {
    if (uniqueViolation(error) === 'match_game_matchId_idx_idx') {
      return {
        ok: false,
        status: 409,
        message: `Game ${next} already exists on this matchday — reload before adding.`,
      }
    }
    throw error
  }

  await db.update(matchdays).set({ updatedAt: new Date() }).where(eq(matchdays.id, matchday.id))
  return { ok: true, idx: next }
}

// ---------------------------------------------------------------------------------------------
// Editing metadata, archiving and deleting a matchday (§12, §14)
// ---------------------------------------------------------------------------------------------

/** Every editable column. `undefined` = omitted; `null` clears on the nullable ones. */
export interface MatchdayPatchInput {
  opponentName?: string
  type?: MatchdayType
  typeLabel?: string | null
  playDate?: string
  startMinute?: number
  bestOf?: number
  multisearchUrl?: string | null
  draftUrl?: string | null
  note?: string | null
  status?: MatchdayStatus
}

type ValidatedPatch =
  | { ok: true; value: MatchdayPatchInput }
  | { ok: false; status: 400; message: string }

const nullableText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

/**
 * The partial counterpart of `validateMatchdayBody`: only the keys present are checked, so a PATCH
 * of `{ note }` cannot blank the date. The one cross-field rule (§3: `type = other` needs a label)
 * needs the stored row to merge with, so it is enforced in `updateMatchday`, not here.
 */
export function validateMatchdayPatch(body: unknown): ValidatedPatch {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, status: 400, message: 'A JSON body is required.' }
  }
  const b = body as Record<string, unknown>
  const problems: string[] = []
  const value: MatchdayPatchInput = {}

  if ('opponentName' in b) {
    const name = typeof b['opponentName'] === 'string' ? b['opponentName'].trim() : ''
    if (name === '') problems.push('An opponent name is required.')
    else if (name.length > MAX_TEXT) problems.push('The opponent name is too long.')
    else value.opponentName = name
  }

  if ('type' in b) {
    const type = b['type']
    if (!MATCHDAY_TYPES.includes(type as MatchdayType)) {
      problems.push(`type must be one of ${MATCHDAY_TYPES.join(', ')}.`)
    } else value.type = type as MatchdayType
  }

  if ('typeLabel' in b) {
    const label = b['typeLabel']
    if (label !== null && typeof label !== 'string')
      problems.push('typeLabel must be a string or null.')
    else if (typeof label === 'string' && label.length > MAX_TEXT)
      problems.push('typeLabel is too long.')
    else value.typeLabel = nullableText(label)
  }

  if ('playDate' in b) {
    const date = b['playDate']
    if (typeof date !== 'string' || !DATE_PATTERN.test(date)) {
      problems.push('playDate must be a date, YYYY-MM-DD.')
    } else value.playDate = date
  }

  if ('startMinute' in b) {
    const minute = b['startMinute']
    if (typeof minute !== 'number' || !Number.isInteger(minute) || minute < 0 || minute > 1440) {
      problems.push('startMinute must be a whole minute of the day, 0–1440.')
    } else value.startMinute = minute
  }

  if ('bestOf' in b) {
    const bestOf = b['bestOf']
    if (typeof bestOf !== 'number' || !BEST_OF.includes(bestOf)) {
      problems.push(`bestOf must be one of ${BEST_OF.join(', ')}.`)
    } else value.bestOf = bestOf
  }

  for (const key of ['multisearchUrl', 'draftUrl', 'note'] as const) {
    if (!(key in b)) continue
    const v = b[key]
    if (v !== null && typeof v !== 'string') problems.push(`${key} must be a string or null.`)
    else if (typeof v === 'string' && v.length > MAX_TEXT) problems.push(`${key} is too long.`)
    else value[key] = nullableText(v)
  }

  if ('status' in b) {
    const status = b['status']
    if (!MATCHDAY_STATUSES.includes(status as MatchdayStatus)) {
      problems.push(`status must be one of ${MATCHDAY_STATUSES.join(', ')}.`)
    } else value.status = status as MatchdayStatus
  }

  if (problems.length > 0) return { ok: false, status: 400, message: problems.join(' ') }
  return { ok: true, value }
}

export type UpdateMatchdayResult =
  | { ok: true; matchday: MatchdayRow }
  | { ok: false; status: 400 | 403 | 404; message: string }

/**
 * Any member edits a live matchday; archiving and any change to an archived row are the
 * creator-or-captain actions (§12). The two rules are `@lol/shared`'s — the SPA asks the same
 * question to decide which buttons to render.
 *
 * Raising `bestOf` adds the missing game rows, because the create path already does (§4: the rows
 * exist as soon as the matchday does). Lowering it never deletes a recorded game: a corrected
 * series length must not destroy evidence.
 */
export async function updateMatchday(
  db: Db,
  input: {
    teamId: string
    userId: string
    isCaptain: boolean
    matchdayId: string
    patch: MatchdayPatchInput
  },
): Promise<UpdateMatchdayResult> {
  const { teamId, userId, isCaptain, matchdayId, patch } = input

  const [row] = await db
    .select()
    .from(matchdays)
    .where(and(eq(matchdays.id, matchdayId), eq(matchdays.teamId, teamId)))
  if (!row) return { ok: false, status: 404, message: 'No such matchday.' }

  const ownership = { userId, createdBy: row.createdBy, isCaptain }
  const changesStatus = patch.status !== undefined && patch.status !== row.status
  if (changesStatus && !canDeleteMatchday(ownership)) {
    return {
      ok: false,
      status: 403,
      message: 'Only the creator or a captain can archive this matchday.',
    }
  }
  const editsOnlyStatus = Object.keys(patch).every((key) => key === 'status')
  const refusal = editRefusal(row, ownership)
  if (refusal && (!changesStatus || !editsOnlyStatus)) {
    return { ok: false, status: 403, message: refusal }
  }

  // §3, merged with the stored row: naming the competition can be done in either request
  const type = patch.type ?? row.type
  const typeLabel = 'typeLabel' in patch ? patch.typeLabel : row.typeLabel
  if (type === 'other' && (typeLabel === null || typeLabel === undefined || typeLabel === '')) {
    return {
      ok: false,
      status: 400,
      message: 'type "other" needs a typeLabel — name the competition.',
    }
  }

  const now = new Date()
  const set: Partial<typeof matchdays.$inferInsert> = { updatedAt: now }
  for (const key of ['type', 'typeLabel', 'playDate', 'startMinute', 'bestOf'] as const) {
    if (key in patch) Object.assign(set, { [key]: patch[key] })
  }
  for (const key of ['multisearchUrl', 'draftUrl', 'note'] as const) {
    if (key in patch) Object.assign(set, { [key]: patch[key] })
  }
  if ('status' in patch) set.status = patch.status
  if (patch.opponentName !== undefined) {
    const opponent = await upsertOpponent(db, teamId, patch.opponentName, now)
    set.opponentId = opponent.id
  }

  const [updated] = await db.update(matchdays).set(set).where(eq(matchdays.id, row.id)).returning()

  // §4: raising the series length makes the missing game rows exist, without disturbing any
  if (patch.bestOf !== undefined && patch.bestOf > row.bestOf) {
    await db
      .insert(matchGames)
      .values(
        Array.from({ length: patch.bestOf }, (_, i) => ({
          id: crypto.randomUUID(),
          matchId: row.id,
          idx: i + 1,
          result: null,
          side: null,
          resultSource: 'manual' as const,
        })),
      )
      .onConflictDoNothing()
  }

  return { ok: true, matchday: updated! }
}

export type DeleteMatchdayResult = { ok: true } | { ok: false; status: 403 | 404; message: string }

/**
 * Delete a matchday — creator or captain (§12). Deletion cascades to the game rows and the enemy
 * roster, which is exactly why it is the one owned action: adding is cheap to undo, deleting a
 * three-game scrim with VOD links is not.
 */
export async function deleteMatchday(
  db: Db,
  input: { teamId: string; userId: string; isCaptain: boolean; matchdayId: string },
): Promise<DeleteMatchdayResult> {
  const { teamId, userId, isCaptain, matchdayId } = input

  const [row] = await db
    .select()
    .from(matchdays)
    .where(and(eq(matchdays.id, matchdayId), eq(matchdays.teamId, teamId)))
  if (!row) return { ok: false, status: 404, message: 'No such matchday.' }

  if (!canDeleteMatchday({ userId, createdBy: row.createdBy, isCaptain })) {
    return {
      ok: false,
      status: 403,
      message: 'Only the creator or a captain can delete this matchday.',
    }
  }

  await db.delete(matchdays).where(eq(matchdays.id, row.id))
  return { ok: true }
}

// ---------------------------------------------------------------------------------------------
// The archive view's filters (§10.4, §14)
// ---------------------------------------------------------------------------------------------

export interface MatchdayListQuery {
  type?: MatchdayType
  from?: string
  to?: string
}

type ValidatedListQuery =
  | { ok: true; value: MatchdayListQuery }
  | { ok: false; status: 400; message: string }

/** A real calendar date, not just the shape: `2027-13-01` matches the pattern and is not a day. */
function isCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/**
 * `?type=&from=&to=` (§14). No default window here: "last 90 days" is a *view* decision, and one
 * invented in the API would also be applied to the head-to-head query. The SPA computes its window
 * from the team's clock (§7) and puts it in the URL, where it is visible and shareable.
 */
export function parseMatchdayListQuery(query: unknown): ValidatedListQuery {
  const q = (query ?? {}) as Record<string, unknown>
  const problems: string[] = []
  const value: MatchdayListQuery = {}

  if (q['type'] !== undefined) {
    const type = q['type']
    if (!MATCHDAY_TYPES.includes(type as MatchdayType)) {
      problems.push(`type must be one of ${MATCHDAY_TYPES.join(', ')}.`)
    } else value.type = type as MatchdayType
  }

  for (const key of ['from', 'to'] as const) {
    const raw = q[key]
    if (raw === undefined) continue
    if (typeof raw !== 'string' || !isCalendarDate(raw)) {
      problems.push(`${key} must be a date, YYYY-MM-DD.`)
    } else value[key] = raw
  }

  if (problems.length > 0) return { ok: false, status: 400, message: problems.join(' ') }
  return { ok: true, value }
}
