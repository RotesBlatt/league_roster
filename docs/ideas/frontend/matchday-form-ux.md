# Idea — matchday form UX (opponent suggestions, console controls)

**Status:** idea, nothing implemented.
**Depends on:** `ui-rework.md` — the console `Select` visual language and the tokens are what the
new controls are drawn with.
**Interacts with:** `ui-rework.md` slice 7 (Matches) — the skin items (date, time, list sizing) sit
on that slice's tokens; the opponent suggestions are behavioural and live outside ui-rework's
skin-only rule.
**Introduces:** `GET /opponents?q=` (substring search of the team's opponents, top 8), a
console-style `DatePicker` and `TimePicker`/`TimeSelect` built on the `Select` visual language,
and a `Combobox` on the modal's Opponent field.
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
  the "same opponent" fold in `matchday-write.ts`; top ~8, newest first. Free text for a brand-new
  opponent is always allowed.
- **List opens on focus and on typing.** Focus with an empty input shows the team's recent
  opponents (top 8); typing filters with the substring match.
- **The Serie overflow is fixed in the shared `Select`** (`components/ui/Select.tsx`), not local to
  this form: the open list becomes absolutely positioned under the control with a `max-height` and
  internal scroll. Every consumer (Liga, Serie, Win/Lose, Archived…) benefits.
- **Date and time become console controls**, matching the `Select` visual language: a button-like
  field opening a page-drawn, absolutely-positioned, internally scrolling popup. No native
  `<input type="date">`/`<input type="time">` remains.
- **Time is a 24-hour list** (15-minute steps, `HH:MM` labels) drawn in the brand colour — the
  locale cannot override it, unlike the native input.
- **The modal becomes `centered`, `size="xl"`, with a max-height and an internally scrolling form
  body** — the form stays inside the viewport and the dropdowns stay inside the form.
- **Picking a suggestion only fills the field** — no head-to-head shortcut inside the modal; that
  page stays reachable from the opponent elsewhere.
- **The date picker accepts typed `YYYY-MM-DD`** as well as picking from the calendar popup; the
  text input and calendar show the same value.
- **The time list uses fixed 15-minute steps** everywhere; no per-team configuration.

## 3. Suggested patch sequence (test-first each)

1. **API:** `GET /opponents?q=` with unit + integration tests (guard 401, team scoping, substring
   and normalisation, top-8 cap, empty `q` returns recent).
2. **Shared `Select` fix:** absolute positioning + `max-height`/internal scroll; test the behaviour
   that matters without a DOM harness where possible.
3. **Date control:** console-style `DatePicker` reusing the `Select` language.
4. **Time control:** console-style 24h list in the brand colour.
5. **Opponent combobox:** wire the endpoint into the field, free text preserved.
6. **Modal shell:** `centered`, `size="xl"`, capped height with internal form scroll.

## 4. Open questions

None — all three were settled during grilling and recorded in §2 (suggestion list only, calendar
+ typeable `YYYY-MM-DD`, 15-minute steps everywhere).
