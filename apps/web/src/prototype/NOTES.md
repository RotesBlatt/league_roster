# Prototype notes — Hextech Console

**Question:** the reimagined app shell and pages, after dropping the skin-only constraint.

**How to run:** `bun run prototype` (Vite only, no API/DB/login needed), then
`http://localhost:5173/prototype/design`.

**Status:** A and B were removed; C — Hextech Console is the only direction. The prototype is
throwaway and lives only until the production port lands.

## Surfaces

- **Roster** — command bar, metric strip, flat table + inspector, form panels.
- **Planner** — 09:00–00:00 half-hour grid, interactive painting, playable windows as connected
  outlines, side cards (windows/missing/autosave).
- **Pools** — one column per player (role + player name in header), main/situational/blind bands,
  56px champion chips, `?` hover/focus legend, no selected-champion panel.
- **Matches** — metrics, matchday list + detail, games + timestamped VOD links, draft pill,
  enemy roster with op.gg/DeepLoL links + multisearch, H2H beside the opponent, no bottom panels.
- **Stats** — metric strip + player stat cards.

## Rules settled in the lab

- Glow only on focal/current elements (primary CTA, active tab underline, selected row, playable
  window outline, crest, avatar ring, status dots); flat surfaces; gradients on accents only;
  static violet wash + faint grid background.
- No search/bell mockup chrome; no enemy champions on the roster row (picks are per game).
