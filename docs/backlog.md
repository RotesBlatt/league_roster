# UI rework backlog — Hextech Console port

Companion to [`ideas/done/ui-rework.md`](ideas/done/ui-rework.md) §11. The design lab was
used as the visual reference and removed when the port landed. One slice = one patch = one commit,
in this order. Every slice was verified with `bun run test`, `bun run typecheck` and `bun run check`
(`bun run test:db` only if the API is touched — the port never touches it); the idea doc status is
updated when a slice lands.

## Done (committed)

- **1–5** — `ui-rework` foundation: arcane tokens in `theme.ts`, 72rem centred `PageContainer`, nav
  tabs, `Tag` vocabulary replacing `Badges.tsx`, role/rank art and icon vocabulary, per-page
  containers and overflow menus, auth/welcome/new-team narrow columns.
- **6a–6c** — mobile shell drawer + `nav.ts` data, roster list shape, admin list shapes.
- **Console port 1–8** — Hextech Console: tokens + fonts, command-bar shell + 1240px `PageContainer`,
  primitives (`Button`/`Panel`/`MetricCard`/`HelpPopover`, table + inspector shells), roster table +
  inspector, planner grid + side column, pools per-player columns + `?` legend, matches metric strip
  + master-detail with matchday detail blocks, enemy/games tables on the console select, stats
  metric strip + expandable player table with folded game log (decisions in `ui-rework.md` §11.8).
- **Console port 9a–9e** — remaining pages: auth (login/join) and welcome on `AuthPanel` with the
  League Roster crest/wordmark and console primary buttons; `index.html` title; profile sections on
  terms Panels with Add account primary; create-team card on a Panel; admin title/unavailable panel,
  team settings Panel with primary Save, invites/members Panels with `DataTable` shells, primary
  Create invite, and flat mobile `InviteList`/`MemberList` rows (decisions in `ui-rework.md` §11.9).
- **Prototype (design lab)** — Hextech Console direction iterated to five surfaces:
  Roster, Planner (09:00–00:00 grid, connected playable windows), Pools (per-player columns, `?`
  legend), Matches (enemy roster + op.gg/DeepLoL links, draft/VOD links, H2H beside opponent), Stats.
  Quiet-glow rule recorded in `ui-rework.md` §11.1; the lab was removed in slice 10.
- **Console port 10** — mobile/a11y sweep: wide tables scroll in their own containers, the mobile
  game log uses the desktop table, welcome guttering, account wrapping/alignment and team-name
  truncation; 44px touch-target floor; global focus-visible ring; keyboard/touch pool chip actions,
  roster row selection, champion picker navigation and mobile avatar label; hover-only facts moved
  to visible/accessible content; contrast/motion/token cleanup (decisions in `ui-rework.md` §11.10).
  Prototype folder, route and script are gone.

## Remaining — port slices

None — all port slices landed.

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
