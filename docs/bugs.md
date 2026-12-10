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

**Next id:** `B8`

| Id | Sev | Area | Bug | Found |
| --- | --- | --- | --- | --- |
| B4 | major | dev tooling | A hot-reload module error kills the dev API for good; Vite keeps serving and the page shows nothing | 2026-11-29 |
| B5 | major | matchdays UI | The W/L select in the games table is too narrow: the chosen value is clipped | 2026-12-02 |
| B6 | minor | matchdays UI | A `Select`'s selected-option marker sits on the left, so the chosen value looks "tabbed in" | 2026-12-02 |
| B7 | minor | matchdays UI | "Ein Gegner wird gebraucht" is shown in a freshly opened create form, before anything was typed | 2026-12-02 |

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

### B5 — the W/L select clips its own value

**Repro.** Open a matchday (`/t/<slug>/matches`), look at the games table's W/L column.

**Actual.** The column is `w={72}` and the `NativeSelect` renders a chosen value plus Mantine's own
padding and chevron, so `W`, `L` and `–` are partially cut off — in the primary action of the page,
the one a member taps at 23:40.

**Expected.** The value is fully readable without widening the row's other cells.

**Suspects (not established).**

- the fixed cell width is smaller than the control's intrinsic width;
- `size="xs"` shrinks the text but not the chevron's reserved space;
- a compact segmented control (two or three tappable letters) may fit better than a select here.

---

### B6 — a select's check marker is on the left, so the value looks indented

**Repro.** Open the create-matchday modal, open the **Serie** or **Wettbewerb** dropdown, pick a value.

**Actual.** The selected option shows its check icon on the **left** of the label, which pushes that
row's text to the right; the chosen row reads as "tabbed in" compared to the others.

**Expected.** The marker is on the right (or absent), and every option's text starts at the same x.

**Suspects (not established).**

- Mantine's `Combobox` check icon is placed per its default theme; a `Combobox`/`Select` theme override
  may move it, and nothing in this repo sets one;
- the `leftSection`-style layout could also be a side effect of a global `MantineProvider` default.

---

### B7 — a validation message appears before the member typed anything

**Repro.** On `/t/<slug>/matches`, click **+ Match**.

**Actual.** The form opens with "Ein Gegner wird gebraucht." in red, and **Anlegen** disabled, before
the opponent field was ever touched.

**Expected.** A fresh form is quiet: no error until the field was touched or the form was submitted.
The disabled button is enough of a hint for an obviously empty field.

**Suspects (not established).**

- `formErrors(draft)` is evaluated on every render and has no notion of "touched";
- the same validator feeds `isSubmittable`, so the fix needs a separate "show errors" flag rather than
  dropping the rule.

---
