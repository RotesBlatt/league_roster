import type { MultisearchAccount } from '@lol/shared'
import { ENEMY_KINDS, type EnemyKind, ROLES, type Role } from '@lol/shared'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { enemyPlayers, matchdays, opponents } from '../db/schema.ts'
import { editRefusal } from './matchday-write.ts'

/**
 * The multisearch import and the enemy roster (matchdays.md §5, §6).
 *
 * Import is a **draft, never a commit**: rows are added, an account that vanished is *ignored*, and
 * nothing is ever deleted. The URL format is third-party and will change; the people in the link are
 * not necessarily the people who play (subs, a coach, an account their own list forgot) — and a role
 * a human assigned must survive both.
 *
 * The diff is pure and lives here rather than in `packages/shared` because only the server applies
 * it: the SPA pastes the *same* shared parser (§5.2) and shows its own preview, then posts.
 */

/** The identity of an account across pastes: case-folded `name#tag`. */
export function accountKey(account: { gameName: string; tagLine: string }): string {
  return `${account.gameName.toLowerCase()}#${account.tagLine.toLowerCase()}`
}

export interface ExistingEnemyPlayer {
  id: string
  /** NULL only for a coach (§6.1) — such a row is manual and cannot come from a link */
  gameName: string | null
  tagLine: string | null
  ignored: boolean
}

export interface EnemyImportDiff {
  /** accounts in the link that have no row yet */
  add: MultisearchAccount[]
  /** existing rows the link still contains — untouched, so a manual role and its notes survive */
  keep: string[]
  /** existing rows the link no longer contains — `ignored = true`, never deleted (§5.3) */
  ignore: string[]
}

/**
 * Which rows an import changes (§5.3). Three rules that are easy to get wrong:
 *
 *   - a **coach** row has no account, so it can never match and must never be ignored by an import;
 *   - a row a human **hid** (`ignored = true`) that reappears is "keep": un-hiding is a human
 *     decision, not a side effect of someone fixing a typo in their list;
 *   - an account that vanished is ignored, not deleted — its role and per-player notes are the
 *     reason the row exists.
 */
export function diffEnemyImport(
  existing: readonly ExistingEnemyPlayer[],
  incoming: readonly MultisearchAccount[],
): EnemyImportDiff {
  const known = new Map<string, ExistingEnemyPlayer>()
  for (const row of existing) {
    if (row.gameName === null || row.tagLine === null) continue
    known.set(accountKey({ gameName: row.gameName, tagLine: row.tagLine }), row)
  }

  const seen = new Set<string>()
  const add: MultisearchAccount[] = []
  const keep: string[] = []
  for (const account of incoming) {
    const key = accountKey(account)
    seen.add(key)
    const row = known.get(key)
    if (row) keep.push(row.id)
    else add.push(account)
  }

  const ignore = existing
    .filter((row) => {
      if (row.gameName === null || row.tagLine === null) return false
      return !seen.has(accountKey({ gameName: row.gameName, tagLine: row.tagLine }))
    })
    .map((row) => row.id)

  return { add, keep, ignore }
}

export type EnemyImportResult =
  | { ok: true; added: number; kept: number; ignored: number }
  | { ok: false; status: 403 | 404; message: string }

/**
 * Apply the diff (§5.3). The matchday must be this team's — a foreign id is *absent*, 404, and
 * never a 403 (§12). `multisearchUrl` is stored **verbatim** (§5.1): a re-built URL is a guess about
 * a third party's format, and the pasted one works by definition.
 */
export async function importEnemyPlayers(
  db: Db,
  input: {
    teamId: string
    userId: string
    isCaptain: boolean
    matchdayId: string
    accounts: MultisearchAccount[]
    multisearchUrl?: string | null
  },
): Promise<EnemyImportResult> {
  const { teamId, userId, isCaptain, matchdayId, accounts, multisearchUrl } = input

  const [matchday] = await db
    .select({ id: matchdays.id, status: matchdays.status, opponentId: matchdays.opponentId })
    .from(matchdays)
    .where(and(eq(matchdays.id, matchdayId), eq(matchdays.teamId, teamId)))
  if (!matchday) return { ok: false, status: 404, message: 'No such matchday.' }

  const refusal = editRefusal(matchday, { userId, createdBy: null, isCaptain })
  if (refusal) return { ok: false, status: 403, message: refusal }

  const existing = await db
    .select({
      id: enemyPlayers.id,
      gameName: enemyPlayers.gameName,
      tagLine: enemyPlayers.tagLine,
      ignored: enemyPlayers.ignored,
    })
    .from(enemyPlayers)
    .where(eq(enemyPlayers.matchId, matchday.id))

  const diff = diffEnemyImport(existing, accounts)
  const now = new Date()

  if (diff.add.length > 0) {
    await db.insert(enemyPlayers).values(
      diff.add.map((account) => ({
        id: crypto.randomUUID(),
        matchId: matchday.id,
        // §6: the link carries no roles, so the import creates unassigned players
        position: null,
        kind: 'player' as const,
        gameName: account.gameName,
        tagLine: account.tagLine,
        ignored: false,
      })),
    )
  }

  for (const id of diff.ignore) {
    await db.update(enemyPlayers).set({ ignored: true }).where(eq(enemyPlayers.id, id))
  }

  await db
    .update(matchdays)
    .set({
      updatedAt: now,
      ...(multisearchUrl !== undefined && multisearchUrl !== null ? { multisearchUrl } : {}),
    })
    .where(eq(matchdays.id, matchday.id))

  /**
   * The link also lives on the **opponent** (§9, §5.1): it is knowledge about their team, so the next
   * scrim against them starts with it instead of a second paste — which is what lets the UI collapse
   * the paste box into this link. A plain `Name#TAG` import carries no URL and leaves it alone.
   */
  if (multisearchUrl !== undefined && multisearchUrl !== null) {
    await db
      .update(opponents)
      .set({ multisearchUrl })
      .where(and(eq(opponents.id, matchday.opponentId), eq(opponents.teamId, teamId)))
  }

  return { ok: true, added: diff.add.length, kept: diff.keep.length, ignored: diff.ignore.length }
}

const MAX_URL = 2000

export interface EnemyPlayerPatchInput {
  position?: Role | null
  kind?: EnemyKind
  ignored?: boolean
}

type ValidatedEnemyPatch =
  | { ok: true; value: EnemyPlayerPatchInput }
  | { ok: false; status: 400; message: string }

/**
 * Role, kind and the "not a player" flag (§5.4, §6). Reports every problem at once, like the other
 * partial validators. `position` is not derived from anything: roles cannot be inferred from a Riot
 * ID, so a human assigns them — and a human assignment is a fact.
 */
export function validateEnemyPatch(body: unknown): ValidatedEnemyPatch {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, status: 400, message: 'A JSON body is required.' }
  }
  const b = body as Record<string, unknown>
  const problems: string[] = []
  const value: EnemyPlayerPatchInput = {}

  if ('position' in b) {
    const position = b['position']
    if (position !== null && !ROLES.includes(position as Role)) {
      problems.push(`position must be one of ${ROLES.join(', ')}, or null.`)
    } else value.position = position as Role | null
  }

  if ('kind' in b) {
    const kind = b['kind']
    if (!ENEMY_KINDS.includes(kind as EnemyKind)) {
      problems.push(`kind must be one of ${ENEMY_KINDS.join(', ')}.`)
    } else value.kind = kind as EnemyKind
  }

  if ('ignored' in b) {
    const ignored = b['ignored']
    if (typeof ignored !== 'boolean') problems.push('ignored must be a boolean.')
    else value.ignored = ignored
  }

  if (problems.length > 0) return { ok: false, status: 400, message: problems.join(' ') }
  return { ok: true, value }
}

export type UpdateEnemyPlayerResult =
  | { ok: true; player: typeof enemyPlayers.$inferSelect }
  | { ok: false; status: 400 | 403 | 404; message: string }

/**
 * Assign a role, a kind, or hide an account (§5.4, §6). One cross-field rule, enforced against the
 * merged row: **a coach has no position** and a player/sub always has an account (§3's CHECK, spelled
 * out here so the answer is a 400 with a sentence rather than a constraint violation).
 */
export async function updateEnemyPlayer(
  db: Db,
  input: {
    teamId: string
    userId: string
    isCaptain: boolean
    matchdayId: string
    playerId: string
    patch: EnemyPlayerPatchInput
  },
): Promise<UpdateEnemyPlayerResult> {
  const { teamId, userId, isCaptain, matchdayId, playerId, patch } = input

  const [matchday] = await db
    .select({ id: matchdays.id, status: matchdays.status })
    .from(matchdays)
    .where(and(eq(matchdays.id, matchdayId), eq(matchdays.teamId, teamId)))
  if (!matchday) return { ok: false, status: 404, message: 'No such matchday.' }

  const refusal = editRefusal(matchday, { userId, createdBy: null, isCaptain })
  if (refusal) return { ok: false, status: 403, message: refusal }

  const [row] = await db
    .select()
    .from(enemyPlayers)
    .where(and(eq(enemyPlayers.id, playerId), eq(enemyPlayers.matchId, matchday.id)))
  if (!row) return { ok: false, status: 404, message: 'No such enemy player.' }

  const kind = patch.kind ?? row.kind
  const position = 'position' in patch ? patch.position : row.position
  if (kind === 'coach' && position !== null) {
    return {
      ok: false,
      status: 400,
      message: 'A coach has no position — clear the role when marking a coach.',
    }
  }
  // a coach that becomes a player again needs an account; §6.1 allows a coach without one
  if (kind !== 'coach' && (row.gameName === null || row.tagLine === null)) {
    return {
      ok: false,
      status: 400,
      message: 'This row has no Riot ID — it can only be a coach.',
    }
  }

  const set: Partial<typeof enemyPlayers.$inferInsert> = {}
  for (const key of ['position', 'kind', 'ignored'] as const) {
    if (key in patch) Object.assign(set, { [key]: patch[key] })
  }

  const [updated] = await db
    .update(enemyPlayers)
    .set(set)
    .where(eq(enemyPlayers.id, row.id))
    .returning()
  if (!updated) return { ok: false, status: 404, message: 'No such enemy player.' }

  await db.update(matchdays).set({ updatedAt: new Date() }).where(eq(matchdays.id, matchday.id))
  return { ok: true, player: updated }
}

export { MAX_URL }
