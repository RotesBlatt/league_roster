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

**Next id:** `B5`

| Id | Sev | Area | Bug | Found |
| --- | --- | --- | --- | --- |
| B3 | major | riot accounts / sync | An account whose puuid Riot stops accepting never syncs again, and nothing says so | 2026-11-29 |
| B4 | major | dev tooling | A hot-reload module error kills the dev API for good; Vite keeps serving and the page shows nothing | 2026-11-29 |

### B3 — an invalidated puuid fails silently, forever

**Repro.** Add a Riot account, then have Riot's binding for that Riot ID change underneath it (observed
for `RotesBlatt#401` on `euw1`), and wait for the hourly loop or start a backfill.

**Actual.**

- `GET /lol/match/v5/matches/by-puuid/{stored}/ids` → `400 Bad Request - Exception decrypting
  <puuid>`, on the regional (`europe`) **and** the platform (`euw1`, summoner-v4) host.
- `GET /riot/account/v1/accounts/by-riot-id/RotesBlatt/401` → `200` with a **different** puuid
  (`5L1zt_fU9hw…`), which does have games (`EUW1_8060475419`).
- The row was written `2026-11-21T20:59:16Z` with `verifiedAt` set and `summonerLevel: 369`,
  `profileIconId: 657`, `flexTier: DIAMOND III` — so all three calls succeeded **with that puuid** at
  insert time. It was not junk when it was stored.
- Afterwards: `match_backfill_account.lastError = 'bad_request'`, the account is written off, the
  stats page stays empty, and **no surface in the app says the account is unreadable**.
- Before the write-off rule, this was worse: every drain retried it every minute, spending a request
  each time and keeping the run `running` forever (which kept the page polling and hid the buttons).

**Expected.** Either the account keeps syncing, or the app says *"this account can no longer be
read — re-add it"*. Silence is the bug.

**Workaround.** Archive the row and add the account again: `riot_account_userId_riot_id_idx` is
partial on `archivedAt is null`, so archiving frees the Riot ID and the add re-resolves through
`lookupAccount` (§5.6 keeps the old row).

**Suspects (not proven).** Three mechanisms produce exactly this and we cannot distinguish them from
the outside: a region/shard transfer (a puuid is minted per shard), the account being deleted and
re-created (Riot ID released, then registered again), or the Riot ID being recycled to someone else.
Only Riot can settle which.

**Notes.** Our model treats `puuid` as immutable for the lifetime of the row, and `verifiedAt` is a
one-time stamp that nothing re-checks. There is no re-verify path at all, so the failure mode is
"this account quietly contributes nothing, forever".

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
