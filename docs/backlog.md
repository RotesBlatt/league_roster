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
- **Prototype (uncommitted design lab)** — Hextech Console direction iterated to five surfaces:
  Roster, Planner (09:00–00:00 grid, connected playable windows), Pools (per-player columns, `?`
  legend), Matches (enemy roster + op.gg/DeepLoL links, draft/VOD links, H2H beside opponent), Stats.
  Quiet-glow rule recorded in `ui-rework.md` §11.1.

## Remaining — port slices (one patch each, stop for review)

| # | Slice | Scope | Tests first |
| --- | --- | --- | --- |
| 1 | **Tokens + fonts** | `lib/ui/palette.ts`, `styles/tokens.css`, `theme.ts` mapping, font loading | `palette.test.ts`: contrast pairs + tone map |
| 2 | **Shell** | command bar (crest/wordmark, tabs, team switcher/avatar), mobile drawer, 1240px container | `app-layout` + `app-layout-drawer` tests |
| 3 | **Primitives** | `Button`, `Panel/Surface`, `MetricCard`, `Tag` restyle, `HelpPopover`, table/inspector shells | `tag`, `help-popover` tests |
| 4 | **Roster** | new table + inspector/row menu, mobile list behaviour preserved | `roster-page`, `roster-mobile` |
| 5 | **Planner** | 09:00–00:00 grid, connected playable windows, flat painted cells, controls row | pure `lib/planner/window-spans.ts` tests + planner page/frame tests |
| 6 | **Pools** | per-player columns (role + name), bands, 56px chips, `?` legend popover | `pools-page` updates |
| 7 | **Matches** | metric strip, list + detail, games/VOD links, enemy roster + profile links, draft link, H2H in title | `matches-page`, `matchday-page` updates |
| 8 | **Stats** | metric strip + player stat cards, player stats page | `stats-page` updates |
| 9 | **Admin + profile/auth/welcome/new-team** | apply tokens/surfaces; fix `index.html` dark meta colours/title | existing page tests |
| 10 | **Mobile + a11y sweep, cleanup** | 360/390/740×360 audit, focus-visible, remove prototype folder/route/script, mark done | existing mobile tests |

## Decisions confirmed (2026-12-19)

- **Fonts**: `@fontsource-variable/space-grotesk` + `@fontsource/ibm-plex-mono`.
- **Widths**: 1240px default for team pages, narrow 40rem for auth/profile, drop `wide`.
- **Chrome**: search + bell omitted — removed from the prototype; no dead controls.
- **Crest**: generated team-name monogram now.
- **Mobile**: each page slice includes its own mobile shape; slice 10 audits.

## Old open decisions (still parked)

- **Remote vs vendored League art**: currently `raw.communitydragon.org/latest/...` with fallbacks.
- **Sub / coach icons**: `iconFor('sub')`/`iconFor('coach')` exist but nothing wires them yet.
