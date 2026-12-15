# UI rework backlog — remaining slices

Companion to [`ideas/frontend/ui-rework.md`](ideas/frontend/ui-rework.md). One slice = one patch = one
commit, in this order. Verify every slice with `bun run test`, `bun run test:db` (when the API is
touched), `bun run typecheck` and `bun run check`; update the idea doc status when a slice lands.

## Done (committed)

- **1 — Tokens**: arcane dark palette in `theme.ts` (`brand` violet→pink, `gold`, `info` cyan,
  violet-tinted `dark` surfaces), `lib/ui/tone.ts` tone vocabulary + tests.
- **2 — Shell + `PageContainer`**: 72rem centred column shared by header and pages; nav as underline
  tabs; 40rem narrow / 88rem wide map; icon-only tabs below 48em as a stopgap.
- **3 — `Tag` vocabulary**: `Tag` primitive (`inline` / `chip` / `marker` + tone, tinted borders,
  dot optical nudge), `Tags.tsx` replacing `Badges.tsx`, and every remaining `<Badge>` swept
  (admin, switcher, planner, matches, matchdays, pools, scouting, `PatchStatus`). `success` tone
  added for "complete".
- **4a — Pure icon mappings**: `lib/ui/role-icons.ts`, `lib/ui/rank-emblem.ts`, `lib/ui/icons.ts`
  (CommunityDragon paths verified live; role key is `JGL`, coach icon is `IconSchool`).
- **4b — Icons wired**: `RoleTag` position glyph, `RankTags` tier emblem with tier-colour fallback,
  `AssetIcon` error self-removal, `IconStarFilled`/`IconAlertTriangle`/`IconBan` on main/unverified/
  disabled. Emblem banner cropped to its crest (`RankEmblem.module.css`, 20px box), position glyph
  at 18px.
- **4c — `PatchStatus` leaves the header**: chip moved from the app header to the Stats page header
  beside the title; clock vs refresh glyph via `iconFor`; empty cache stays muted, failed request
  still renders nothing.

## Next

### 5 — Page-by-page placement and hierarchy (one page per patch)

Rule for every page: **one header row** = title left, **exactly one filled primary action** right,
everything secondary (Refresh, Tournament codes, row-level destructive actions on touch) in a
consistent `⋯` overflow `Menu` or muted style. No two buttons competing for the same weight.

- **5a — Roster + profile container**: `PageContainer` widths, drop `Table.ScrollContainer
  minWidth={820}` on desktop (let the table breathe in 72rem), consistent row actions column.
  Profile stays `narrow` (40rem).
- **5b — Stats**: fold `RefreshButton` + `TournamentCodesButton` into the overflow `Menu`; keep one
  primary action; `PatchStatus` sits calmly beside the title.
- **5c — Matches**: tidy the page header band — one primary create action, per-row actions in the
  existing `Menu`, no stray small light buttons.
- **5d — Admin**: compact member actions (Re-enable / Demote / Disable) into the row overflow menu
  where they do not need to be one-click; invites row actions follow the same pattern.
- **5e — Planner**: opt into `wide` (88rem, comment why — it is a matrix) and reduce the stacked
  "what am I looking at" controls (view switch + week switch) where safe.
- **5f — Auth / Welcome / New team**: `narrow` (40rem) container, centred, single primary action.

### 6 — Mobile (last, largest; split per surface)

- **6a — Breakpoints + shell drawer**: declare breakpoints once in `theme.ts`
  (`xs 36em`, `sm 48em`, `md 62em`, `lg 75em`, `xl 88em`); replace the icon-only tab stopgap with a
  burger → `Drawer` holding all destinations + team switcher; avatar stays in the bar.
- **6b — Tables become lists**: roster and admin members/invites render as list rows on mobile
  (role icon, name, rank emblem, actions in a `Menu`); no inner horizontal scroll as mobile story;
  tap targets ≥ 44px.
- **6c — Planner day view**: `WeekGridFrame` takes `visibleDays: number[]`, `columnsFor(days)` stays
  pure in `lib/planner` and unit-tested; one day at a time, 30-minute rows ≥ 28px, day pager; the
  seven-column week remains the desktop view.
- **6d — Hover-only info + touch audit**: every tooltip's fact must also be visible/tappable;
  icon-only controls need `aria-label` + tooltip. Verify 360px and 390px portrait, 740×360 landscape.
- Visual proof for every visual slice: screenshots (desktop 1366/1920 + phone 390).

## Open decisions (from `ui-rework.md` §10)

- **Logo / wordmark**: does the team get one? Not blocking any slice.
- **Remote vs vendored League art**: currently `raw.communitydragon.org/latest/...` with
  graceful fallbacks; vendor the 5 position SVGs + 10 emblems later only if paths prove unstable.
- **Sub / coach icons**: `iconFor('sub')`/`iconFor('coach')` exist but nothing wires them yet —
  wire when roster notes get a dedicated rendering.
