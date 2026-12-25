# Bugs — the bug queue

**This file is a queue, not an archive.** An entry exists for exactly one reason: the bug is not
forgotten before someone works on it. The moment it has a regression test, the entry is **deleted** —
the test that fails without the fix *is* the record, and it cannot rot the way prose does. The file
itself is permanent and stays when the table is empty: an empty queue is a clean queue, not a deleted
one.

## How to use it

- **Record only what you are asked to record.** This is filled on request ("note this, we'll do it
  later"), not by noticing things. A bug journal nobody reads is worse than none.
- **Recording is one patch, no code.** A row plus a section, while the repro is fresh. Mixing it with
  the fix destroys the "fails before, passes after" evidence.
- **Working a bug is one patch.** The failing regression test first, then the fix — and that same
  patch **deletes the row and the section here**. Nothing accumulates: a `Fixed` table would be an
  archive with no reader, and git already remembers what was deleted and why.
- **Ids are never reused.** `B1` means one bug forever, even after its entry is gone, so a commit
  message that cites it stays true. `Next id` below is the only thing a cleanup leaves behind — bump
  it when you add an entry.
- **One bug per entry.** "The header is wrong and also the admin page" is two entries.
- **Record what you saw, then what you think.** *Repro / actual / expected* are observed and
  trustworthy; *suspects* are hypotheses and are labelled as such. A guessed cause written down as
  fact is worse than no entry.

## States

| state | means |
| --- | --- |
| `open` | reproducible, not fixed |
| `blocked` | understood, can't be fixed yet (needs a decision, a dependency, a person) — the blocker is named in its section |

Severity is about the person, not the code: **blocker** = a normal flow cannot be completed;
**major** = it can, but wrongly or confusingly; **minor** = cosmetic, or only on an edge input.

## Open

**Next id:** `B12`

| Id | Sev | Area | Bug | Found |
| --- | --- | --- | --- | --- |
| B4 | major | dev tooling | A hot-reload module error kills the dev API for good; Vite keeps serving and the page shows nothing | 2026-11-29 |
| B8 | major | web + api | Archiving a matchday freezes only the note fields — games and enemy roles stay writable, in the UI and in the API | 2026-12-11 |
| B9 | major | web | Adding a note to a game shifts the whole games display to the left and shrinks it; notes have no fixed width and do not wrap | 2026-12-25 |
| B10 | major | web | Player stats detail has "Show more" on the champion list, but once expanded there is no "Show less" | 2026-12-25 |
| B11 | minor | web | On the profile page the account level wraps to a second line, and the whole profile column feels compressed | 2026-12-25 |

### B4 — a broken import kills the dev server, permanently and silently

**Status note (2026-11-29).** One instance of this class is fixed: an **integrity** failure while
storing a fetched game no longer escapes — it is recorded as a skip and the walk carries on
(`syncAccount` + `isIntegrityViolation`, covered by `test/integration/match-unstoreable.test.ts`,
with a non-zero `unstoreable` count in the `match.sync` log line). **This entry stays open** because
the repro below is a *different* trigger and still fails exactly as described.

**Repro.** With `bun run dev` running, save a module that imports a name that is not exported where
the `import` says (first seen: `isAccountFailure` imported from `match-sync-tick.ts`; it is exported
by `match-sync-state.ts`).

**Actual.** The API logs
`process.unhandled_error`, `kind: "unhandledRejection"`,
`SyntaxError: Export named 'isAccountFailure' not found in module …`, and **exits**. From then on:

- nothing restarts it;
- Vite is still listening on `5173`, so the SPA loads and looks normal;
- every proxied call logs `http proxy error: AggregateError [ECONNREFUSED]` — once per route, every
  poll interval — and the page shows loading/empty states with no hint that the backend is gone.

**Expected.** A module error in development is reported and the server survives (or is restarted),
and either the page or one terminal line says *"API down"*. A fixed import should not need a manual
restart to be noticed.

**Suspects (not established).**

- `index.ts` registers `process.on('unhandledRejection', …)` →
  `destinations.close().finally(() => process.exit(1))`, so any hot-reload module-resolution error
  becomes fatal. Correct in production, hostile under `--hot`.
- `bun --hot` may surface a module error as a rejection instead of reloading.
- `scripts/dev.ts` kills **both** children when either exits. That did not match what was observed
  (Vite was still up while the API was down), so either Vite was started in its own terminal or
  `web.kill()` killed the `bun x vite` wrapper and left the real Vite process alive. Worth confirming
  before "fixing" the wrong process.

**Notes.** The immediate cause was an edit of mine, already corrected; the entry is kept because the
*behaviour* — fatal, unrecoverable, invisible — repeats with every bad edit.

---

### B8 — archiving does not freeze the matchday

**Repro.** Open a matchday and archive it ("Archivieren"). The status becomes `archived`, but the
games table stays fully editable — W/L, side, VOD, note — and so does the enemy roster (roles,
kind). Recording a game on an archived matchday succeeds.

**Actual.** The freeze exists in exactly one place: the metadata PATCH. `updateMatchday`
(`apps/api/src/lib/matchday-write.ts`) runs `canEditMatchday` and answers 403 "This matchday is
archived — a captain has to unlock it first.", and `MetadataPanel` disables the note and draft
fields. `recordGame` and `addGame` (same file) and `updateEnemyPlayer`
(`apps/api/src/lib/enemy-import.ts`) select the matchday by id + team and never look at `status`;
`GamesTable` and `ScoutingPanel` receive no frozen state, so their controls stay live.

**Expected.** §12: "Edit an archived matchday | captain, explicit unlock". An archived row is
frozen for everyone except a captain who unlocked it — the UI disables the controls, and the API
refuses the writes with the same sentence the metadata PATCH already uses.

**Suspects (not established).** The freeze was written per-route instead of once: `updateMatchday`
carries the `canEditMatchday` guard, the game and enemy writers never got one. The fix patch should
guard all three writers — one shared check, not three copies — and disable the two panels, with a
regression test per writer.

---

### B9 — adding a note shifts and shrinks the games table

**Repro.** In the games list / match history, add a note to a game.

**Actual.** The entire games display shifts to the left and the table gets narrower (other columns
are squeezed). Long notes run on without wrapping.

**Expected.** The note column keeps a fixed, already configured maximum width at all times, so the
rest of the table never moves. Notes longer than that width wrap onto multiple lines so the whole
text is readable.

**Suspects (not established).** `NoteCell` (`apps/web/src/components/matches/NoteCell.tsx`) renders
its text and edit input with no width bound inside a flexible table cell (`GamesTable` gives the
note column no fixed width, unlike the fixed columns before it), so the cell grows with its content
and the table redistributes space.

---

### B10 — expanded champion list cannot be collapsed

**Repro.** Open a player's stats detail with more than 15 champions, click "Show more".

**Actual.** More rows appear and the button disappears once the whole list is shown; there is no
way back to the collapsed batch.

**Expected.** A "Show less" control returns the list to the first batch.

**Suspects (not established).** `ChampionStatsTable` (`apps/web/src/components/matches/ChampionStatsTable.tsx`)
renders the button only when `remaining > 0`, and the row limit only ever increases.

---

### B11 — profile account row wraps the level and feels cramped

**Repro.** Open the profile page with an account that has ranks and a main tag.

**Actual.** Ranks + name + main tag fill the row, so the account level drops onto a second line.
Several parts of the page feel compressed.

**Expected.** The account line fits on one line (name, tags, ranks, level), and the profile has more
room — the page column is wider where it needs to be.

**Suspects (not established).** The account row in `AccountsSection` is a `Group gap="xs"` with no
wrap control, and profile routes share the `default` 1240px column from `PAGE_WIDTHS`
(`apps/web/src/lib/ui/page-container.ts`), although the form cards themselves are narrow.

---
