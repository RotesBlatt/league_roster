# Issue tracker: Local Markdown (docs/ideas/)

Issues and PRDs for this repo live as markdown files in `docs/ideas/`,
the existing ideas register. Nothing is tracked online.

## Conventions

- One issue per doc: `docs/ideas/<set>/<slug>.md`, where `<set>` is one of the
  folders listed in the `docs/ideas.md` register (create a new set folder when
  a theme doesn't fit — same commit as the register row).
- Every new doc gets a one-line row in the `docs/ideas.md` register, same commit.
- The doc's `**Status:**` line (`idea` / `in progress` / `done`) is the
  implementation lifecycle and stays authoritative, per `docs/ideas.md`.
- Triage state is a separate `**Triage:**` line near the top of the doc, using
  the role strings in `triage-labels.md`. It does not replace `Status:`.
- Comments and conversation history append under a `## Comments` heading.
- Shipped work moves to `docs/ideas/done/` per the existing convention.

## When a skill says "publish to the issue tracker"

Create `docs/ideas/<set>/<slug>.md` (new set folder if needed) and add its row
to the `docs/ideas.md` register, in the same commit.

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or
the slug directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a doc with one **child** doc per ticket.

- **Map**: `docs/ideas/<set>/<effort>.md` — the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `docs/ideas/<set>/<effort>/<NN>-<slug>.md`, numbered from `01`.
  A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`);
  a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top; unblocked when every
  listed file is `resolved`.
- **Frontier**: scan the effort folder for open, unblocked, unclaimed tickets;
  first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under `## Answer`, set `Status: resolved`, then
  append a context pointer to the map's Decisions-so-far.
