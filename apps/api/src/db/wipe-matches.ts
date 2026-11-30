import { wipeMatches } from '../lib/match-wipe.ts'
import { createDb } from './create.ts'

/**
 * Deletes every stored game — the "start the dataset fresh" path.
 *
 * Use it when the shape of what we store changes and the old rows are worth less than a clean walk:
 * a wipe followed by the captain's backfill re-reads the window with the *new* writer, which is what
 * archiving the raw payload needs for games stored before it existed.
 *
 * **It lives here, next to `migrate.ts`, and not in `scripts/`,** because the runtime image copies
 * `apps/api/src` and `apps/api/drizzle` but *not* `scripts/` — a maintenance entrypoint outside `src`
 * is a command that works on a laptop and is "file not found" in the container. `docker/entrypoint.sh`
 * already runs `bun apps/api/src/db/migrate.ts` for the same reason.
 *
 * **It is global, not per team** (`../lib/match-wipe.ts` explains why: a game belongs to Riot, not to
 * a tenant). It refuses without `--yes`, and it always prints what it took, per table, so the
 * operator has a record of the run rather than a silent empty database.
 *
 * Usage on the host:      `bun run db:wipe:matches --yes`
 * Usage in a container:   `docker compose run --rm --entrypoint bun app \
 *                           apps/api/src/db/wipe-matches.ts --yes`
 * `docker compose run` still starts `db` and runs `pre-migrate`, so a dump is taken first — a free
 * backup before a destructive command. Stop `app` first if you do not want the hourly sync racing it.
 */
const url = process.env.DATABASE_URL

/**
 * `console` is not used in `src/` (house rule), and a pino logger would drag `env` back in — the very
 * dependency this file exists without. For a maintenance command, diagnostics on stderr are right.
 */
const log = (message: string) => process.stderr.write(`${message}\n`)

if (!url) {
  log('[wipe] DATABASE_URL is not set. Copy .env.example to .env (docker compose up -d db).')
  process.exit(1)
}

if (!process.argv.includes('--yes')) {
  const redacted = url.replace(/:[^:@/]*@/, ':***@')
  log(
    `[wipe] This would delete every game in ${redacted}:\n` +
      '  match, match_participant, match_raw, match_annotation, tournament_game,\n' +
      '  match_skip, match_backfill, match_backfill_account\n' +
      'It keeps teams, members, accounts, tournaments and their codes, the champion cache,\n' +
      'account_sync and match_refresh (see apps/api/src/lib/match-wipe.ts for why).\n' +
      'Re-run with --yes to actually delete.',
  )
  process.exit(2)
}

const { db, close } = createDb(url)
try {
  const counts = await wipeMatches(db)
  for (const [table, rows] of Object.entries(counts)) log(`[wipe] ${table}: ${rows}`)

  const total = Object.values(counts).reduce((sum, rows) => sum + rows, 0)
  log(`[wipe] done — ${total} rows deleted`)
} finally {
  await close()
}
