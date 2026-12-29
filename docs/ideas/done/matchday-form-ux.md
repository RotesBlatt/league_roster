# Idea — matchday form UX (opponent suggestions, console controls)

**Status:** done — 2026-12-29, commits `f855b1d`, `dcda7b7`, `56d562a`, `5405af2`, `3ad746b`, `6a99718`, `aa81207`, `3a34878`, `cf68ef3`, `aa09e5b`, `654350c`.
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
- **The console popups escape the modal's scroll flow via a portal.** The shared `Select`,
  `TimePicker` and `Combobox` render their open list on `document.body` with fixed positioning
  under the field (`lib/ui/use-portal-list.ts`) and a `max-height` with internal scroll. Opening
  Serie, Start time or Opponent no longer grows the modal's scrollable content, and the list may
  extend past the dialog — the same behaviour as the date picker's calendar. Every consumer
  (Liga, Serie, Win/Lose, Archived…) benefits.
- **Date and time become console controls**, matching the `Select` visual language: a field
  opening a portaled, internally scrolling popup. No native
  `<input type="date">`/`<input type="time">` remains. Both are reusable components in
  `components/ui`; the profile/welcome birthday field uses the `DatePicker` too.
- **The `DatePicker` is Mantine's `@mantine/dates` styled down** to the console skin — the
  calendar math (month lengths, leap years, keyboard nav) is already solved there; the skin is CSS
  we control. It displays `DD-MM-YYYY` and accepts typed `DD-MM-YYYY` only — display, input and
  stored value are one format family (`YYYY-MM-DD` stays the stored format). Its calendar dropdown
  renders in a Mantine portal and inherits the app's dark palette, brand colour, font and radius,
  which is accepted as already in style — no separate popup skin.
- **Time is a 24-hour list** (15-minute steps, `HH:MM` labels) drawn in the brand colour — the
  locale cannot override it, unlike the native input — **plus a typed `HH:MM` override**. An
  unparseable typed value keeps the last valid time and surfaces the form's inline error; nothing
  invalid can be submitted.
- **The modal keeps its top-aligned `size="lg"` shell with a capped height and an internally
  scrolling form body** — centring and `xl` were rejected during review; the title stays put and
  long form content scrolls inside the body.
- **Picking a suggestion only fills the field** — no head-to-head shortcut inside the modal; that
  page stays reachable from the opponent elsewhere.
- **The time list uses fixed 15-minute steps** everywhere; no per-team configuration.

## 3. Suggested patch sequence (test-first each)

1. ~~**API:** `GET /opponents?q=` with unit + integration tests (guard 401, team scoping, substring
   and normalisation, top-8 cap, empty `q` returns recent).~~ — **landed** (`f855b1d`).
2. ~~**Shared `Select` fix:** `max-height`/internal scroll~~ — **already in the code**
   (`04b7bc5`) for the list itself. The in-flow absolute positioning was later replaced by a
   portaled fixed overlay (`cf68ef3`) so the list cannot grow the modal's scroll area.
3. ~~**Date control:** `DatePicker` in `components/ui` — Mantine `@mantine/dates` styled down to
   the console skin, `DD-MM-YYYY` display and typed input.~~ — **landed** (`dcda7b7` component,
   `56d562a` wiring). **Follow-up landed:** the profile/welcome birthday field adopts it too
   (`654350c`), with the hint between label and input; the calendar popup inherits the Mantine
   theme and needed no extra skin.
4. ~~**Time control:** `TimePicker` in `components/ui` — 24h list in the brand colour plus typed
   `HH:MM` override, keep-last-valid on bad input.~~ — **landed** (`5405af2` rules, `3ad746b`
   control, `6a99718` wiring, `aa81207` field-is-the-whole-control).
5. ~~**Opponent combobox:** wire the endpoint into the field, free text preserved.~~ — **landed**
   (`3a34878`).
6. ~~**Modal shell:** capped height with internal form scroll.~~ — **landed** (`aa09e5b`);
   popups portaled out of the modal shell (`cf68ef3`). The modal stays top-aligned `size="lg"`.

### Implementation notes (patches 3–6)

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
- **The opponent suggestions fetch while the list is open**, keyed by the typed `q`; picking
  fills the field, and a typed name that is not suggested still submits as free text.
- **Console popups render through a portal on `document.body`** (`usePortalList`), fixed under
  their field and repositioned on resize/ancestor scroll; outside-click checks include the
  portaled list so picking still works. This keeps the modal body's scroll height independent
  of open dropdowns.
- **The modal shell stays `size="lg"` and top-aligned**; `.modalContent` stacks header and body
  without scrolling itself, and `.modalBody` is the one scrolling region.
- **The profile/welcome birthday field reuses `DatePicker`** (`ProfileSection`), with its hint
  rendered between the label and the date segments; the calendar popup is accepted as-is because
  it inherits the Mantine theme.

## 4. Open questions

None — settled during grilling and recorded in §2 (suggestion list only, Mantine `DatePicker`
styled down displaying/accepting `DD-MM-YYYY`, time list + typed override with keep-last-valid on
bad input, most-recently-played ordering, reusable `components/ui` controls).
