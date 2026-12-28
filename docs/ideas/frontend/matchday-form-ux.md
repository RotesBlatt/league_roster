# Idea — matchday form UX (opponent suggestions, console controls)

**Status:** in progress — patches 1–4 landed (see §3); 5–6 open.
**Depends on:** `ui-rework.md` — the console `Select` visual language and the tokens are what the
new controls are drawn with.
**Interacts with:** `ui-rework.md` slice 7 (Matches) — the skin items (date, time, list sizing) sit
on that slice's tokens; the opponent suggestions are behavioural and live outside ui-rework's
skin-only rule.
**Introduces:** `GET /opponents?q=` (substring search of the team's opponents, top 8, most
recently played first), a console-skinned `DatePicker` (Mantine `@mantine/dates`, styled down)
and a `TimePicker` (24h list + typed override) in `components/ui`, and a `Combobox` on the
modal's Opponent field.
**Triage:** ready-for-agent

## 1. The idea

The "Neuer Matchday" modal (`MatchesPage.tsx` → `NewMatchdayForm.tsx`) carries five rough edges:

1. **Opponent** is a plain `TextInput`. A member who has played "Anes" before types it from memory
   and can drift into "Anse" — creating a duplicate opponent that fragments the head-to-head and
   the scouting note (§9–§11 of matchdays). The field should suggest past opponents with a similar
   name as the member types.
2. **Date** is a native `<input type="date">`, so it wears the browser's grey default instead of
   the console look. The platform popup ignores the page's colours.
3. **Serie** opens the shared `Select`'s list inline in the field's flow, so the open list stretches
   the modal content and makes the whole popup scrollable — the drawer should stay inside the
   popup's own area and scroll internally when long.
4. **Start time** is a native `<input type="time">`; AM/PM vs 24h follows the browser locale, and
   it cannot be forced to 24h or coloured. It should show `HH:MM` in the brand colour.
5. **The modal itself** is top-aligned (Mantine default) and `size="lg"`. It should sit centred
   in the viewport, be a bit bigger (`xl`), and cap its height with the form body scrolling
   internally — so the controls' popups stay inside the modal rather than growing it.

## 2. Decisions

- **One idea, one doc.** All four are polish on one form sharing one verification surface (the
  modal); the register keeps them as a single `frontend` row.
- **The opponent field is a `Combobox`, not a drawer.** Suggestions drop under the field, arrow
  keys + Enter pick, the list scrolls internally.
- **Suggestions come from a new endpoint, substring match.** `GET /opponents?q=…` searches the
  team's `opponents` table, case-insensitive, using the same `lower(btrim(name))` normalisation as
  the "same opponent" fold in `matchday-write.ts`; top ~8, **most recently played first** (latest
  `matchday.playDate` per opponent, tie-break `createdAt`) — "recent" means what members remember,
  not when the row was added. Free text for a brand-new opponent is always allowed.
- **List opens on focus and on typing.** Focus with an empty input shows the team's recent
  opponents (top 8); typing filters with the substring match.
- **The Serie overflow is fixed in the shared `Select`** (`components/ui/Select.tsx`), not local to
  this form: the open list becomes absolutely positioned under the control with a `max-height` and
  internal scroll. Every consumer (Liga, Serie, Win/Lose, Archived…) benefits.
- **Date and time become console controls**, matching the `Select` visual language: a field
  opening an absolutely-positioned, internally scrolling popup. No native
  `<input type="date">`/`<input type="time">` remains. Both are reusable components in
  `components/ui` (the profile birthday field adopts the `DatePicker` later, in its own patch).
- **The `DatePicker` is Mantine's `@mantine/dates` styled down** to the console skin — the
  calendar math (month lengths, leap years, keyboard nav) is already solved there; the skin is CSS
  we control. It displays `DD-MM-YYYY` and accepts typed `DD-MM-YYYY` only — display, input and
  stored value are one format family (`YYYY-MM-DD` stays the stored format).
- **Time is a 24-hour list** (15-minute steps, `HH:MM` labels) drawn in the brand colour — the
  locale cannot override it, unlike the native input — **plus a typed `HH:MM` override**. An
  unparseable typed value keeps the last valid time and surfaces the form's inline error; nothing
  invalid can be submitted.
- **The modal becomes `centered`, `size="xl"`, with a max-height and an internally scrolling form
  body** — the form stays inside the viewport and the dropdowns stay inside the form.
- **Picking a suggestion only fills the field** — no head-to-head shortcut inside the modal; that
  page stays reachable from the opponent elsewhere.
- **The time list uses fixed 15-minute steps** everywhere; no per-team configuration.

## 3. Suggested patch sequence (test-first each)

1. ~~**API:** `GET /opponents?q=` with unit + integration tests (guard 401, team scoping, substring
   and normalisation, top-8 cap, empty `q` returns recent).~~ — **landed** (`f855b1d`).
2. ~~**Shared `Select` fix:** absolute positioning + `max-height`/internal scroll~~ — **already in
   the code** (`04b7bc5`): `.list` is absolutely positioned under the control with `max-height`
   and internal scroll. If the Serie overflow still reproduces, it is the modal shell (patch 6),
   not the Select.
3. ~~**Date control:** `DatePicker` in `components/ui` — Mantine `@mantine/dates` styled down to
   the console skin, `DD-MM-YYYY` display and typed input.~~ — **landed** (`dcda7b7` component,
   `56d562a` wiring). **Open follow-up:** the calendar dropdown renders in a portal, so it still
   wears Mantine's default skin — skinning it is its own step.
4. ~~**Time control:** `TimePicker` in `components/ui` — 24h list in the brand colour plus typed
   `HH:MM` override, keep-last-valid on bad input.~~ — **landed** (`5405af2` rules, `3ad746b`
   control, `6a99718` wiring, `aa81207` field-is-the-whole-control).
5. **Opponent combobox:** wire the endpoint into the field, free text preserved. — **next**.
6. **Modal shell:** `centered`, `size="xl"`, capped height with internal form scroll.

### Implementation notes (patches 3–4)

Decisions made while building that refine §2 — the code is the record, this is the map:

- **The `TimePicker` field is the whole control** — no chevron. Clicking the field (or ArrowDown)
  opens the 24h list, like the date picker; the field owns the keyboard in the combobox pattern
  (`aria-activedescendant`), so typing overrides, arrows walk the open list, Enter picks.
- **The highlight follows the typed time**, so Enter after typing keeps the typed value instead of
  a stale list position.
- **Bad typed text** stays visible in the field, emits nothing (the draft keeps the last valid
  time), and the form shows its own refusal (`TIME_ERROR`, shared with `formErrors`) — ungated by
  `touched`, because typing garbage is itself an interaction — and blocks Anlegen until fixed.
- **The `DatePicker` value crossing the boundary** is the stored `YYYY-MM-DD` (or null); the
  segments never leak a format of their own.

## 4. Open questions

None — settled during grilling and recorded in §2 (suggestion list only, Mantine `DatePicker`
styled down displaying/accepting `DD-MM-YYYY`, time list + typed override with keep-last-valid on
bad input, most-recently-played ordering, reusable `components/ui` controls).
