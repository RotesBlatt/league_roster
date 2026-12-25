# UI rework backlog — Hextech Console port

Companion to [`ideas/frontend/ui-rework.md`](ideas/frontend/ui-rework.md) §11. The prototype in
`apps/web/src/prototype/` (dev-only `/prototype/design`, run with `bun run prototype`) is the visual
reference and stays throwaway. One slice = one patch = one commit, in this order. Verify every slice
with `bun run test`, `bun run typecheck` and `bun run check` (`bun run test:db` only if the API is
touched — the port never touches it); update the idea doc status when a slice lands.

## Done (committed)

- **1–5** — `ui-rework` foundation: arcane tokens in `theme.ts`, 72rem centred `PageContainer`, nav
  tabs, `Tag` vocabulary replacing `Badges.tsx`, role/rank art and icon vocabulary, per-page
  containers and overflow menus, auth/welcome/new-team narrow columns.
- **6a–6c** — mobile shell drawer + `nav.ts` data, roster list shape, admin list shapes.
- **Console port 1–7** — Hextech Console: tokens + fonts, command-bar shell + 1240px `PageContainer`,
  primitives (`Button`/`Panel`/`MetricCard`/`HelpPopover`, table + inspector shells), roster table +
  inspector, planner grid + side column, pools per-player columns + `?` legend, matches metric strip
  + master-detail with matchday detail blocks, enemy/games tables on the console select.
- **Prototype (uncommitted design lab)** — Hextech Console direction iterated to five surfaces:
  Roster, Planner (09:00–00:00 grid, connected playable windows), Pools (per-player columns, `?`
  legend), Matches (enemy roster + op.gg/DeepLoL links, draft/VOD links, H2H beside opponent), Stats.
  Quiet-glow rule recorded in `ui-rework.md` §11.1.

## Slice 8 — Stats (grilled 2026-12-20, in progress)

Decisions:

- **Layout**: player table, one row per player — role icon + label, name, winrate + bar, games, W/L, top 3 champions.
- **Expansion**: row click expands inline; accordion, one row open at a time.
- **Metric strip**: Games, Winrate, W / L, Last played (the existing four facts).
- **Header**: `PatchStatus` chip beside title; overflow menu keeps Refresh games + Tournament codes; `BackfillPanel` stays conditional below header.
- **Top champions**: top 3 by games (tiebreak winrate desc, name asc); `Name 9g 67%`, `+N` if more; pure `topChampions()` helper.
- **Player detail page removed**: `/t/:slug/stats/:userId` and `PlayerStatsPage.tsx` deleted. Expanded row holds full champion table + that player's game log (`usePlayerGames`, `Load more`, `Enter a game` → `ManualMatchForm`).
- **Mobile (< md)**: table not rendered — compact player cards with tap-to-expand; game log inside uses compact stacked rows (no sideways-scrolling table).
- **Old URL**: `/stats/:userId` falls through to not-found (no redirect) unless told otherwise.

Patches (one at a time, review between):

- [ ] 1. Pure `topChampions(champions, n)` helper + unit test (TDD).
- [ ] 2. StatsPage console layout: metric strip, player table + accordion champion table, mobile card list, CSS module.
- [ ] 3. Fold game log + `Enter a game` + `ManualMatchForm` into expansion, compact mobile log rows; delete `PlayerStatsPage.tsx` and its route.
- [ ] 4. Docs: record accepted decisions in `ui-rework.md` §11, mark slice landed.

Verify each patch: `bun run test`, `bun run typecheck`, `bun run check` (no API, so no `test:db`).

## Remaining — port slices (one patch each, stop for review)

| # | Slice | Scope | Tests first |
| --- | --- | --- | --- |
| 8 | **Stats** | see above | `stats-page`, `stats-mobile` |
| 9 | **Admin + profile/auth/welcome/new-team** | apply tokens/surfaces; fix `index.html` dark meta colours/title | existing page tests |
| 10 | **Mobile + a11y sweep, cleanup** | 360/390/740×360 audit, focus-visible, remove prototype folder/route/script, mark done | existing mobile tests |

## Decisions confirmed (2026-12-19)

- **Fonts**: `@fontsource-variable/space-grotesk` + `@fontsource/ibm-plex-mono`.
- **Widths**: 1240px default for team pages, narrow 40rem for auth/profile, drop `wide`.
- **Chrome**: search + bell omitted — removed from the prototype; no dead controls.
- **Crest**: generated team-name monogram now.
- **Mobile**: each page slice includes its own mobile shape; slice 10 audits.
- **Screenshots**: not required in patch reports — the owner reviews visually.

## Old open decisions (still parked)

- **Remote vs vendored League art**: currently `raw.communitydragon.org/latest/...` with fallbacks.
- **Sub / coach icons**: `iconFor('sub')`/`iconFor('coach')` exist but nothing wires them yet.
