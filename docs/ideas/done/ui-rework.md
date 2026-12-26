# Idea — a UI rework (LoL palette, real icons, fewer pills, one centred column)

**Status:** done — slices 1–4 landed (tokens, shell + `PageContainer`, `Tag` vocabulary, icons: role glyphs, rank emblems, and the patch chip moved from the app header onto the Stats page header with its clock/refresh glyph), slice 5a (roster table breathes in the 72rem column, profile sits in the 40rem narrow column) slice 5b (Stats secondary actions — refresh and tournament codes — behind one overflow menu) slice 5c (Matches: one filled create action in the header, quiet row actions) slice 5d (Admin row actions behind overflow menus) slice 5e (Planner on the wide 88rem column with one controls row) and slice 5f (auth/welcome/new-team on the narrow column with one primary action); slice 6a (mobile nav: breakpoints declared in `theme.ts`, burger → `Drawer` below `md`, nav destinations extracted to `lib/ui/nav.ts` so header and drawer render one list), slice 6b (roster list shape: `RosterList` below `md` — primary line + row Menu, the table is not rendered) and slice 6c (admin list shapes: `InviteList` + `MemberList` below `md`, invite state + tones extracted to `lib/team/invites.ts` so the table and the list cannot drift) landed; slice 6 (planner day view, tooltips → popovers) landed. **Redesign selected 2026-12-19:** the skin-only rule was dropped; the owner chose the Hextech Console direction from the throwaway design lab (with the quiet-glow rule). §11 records the design spec and the port plan; port slices 1–10 landed (tokens + fonts, shell, primitives, roster, planner, pools, matches, stats, admin + profile/auth/onboarding, mobile/a11y sweep + cleanup).
**Depends on:** nothing technical. It is a **foundation row**, not a dependency: it changes no
behaviour and no endpoint, but anything built afterwards (`team-home.md`'s cards, the matchday page)
should be built on the tokens this lands, otherwise it gets restyled twice.
**Interacts with:** `team-home.md` (new pages are the natural first consumers), `realtime.md` (both
touch `main.tsx`/providers — sequence the patches, don't overlap them), `web-architecture.md` (both
touch `RosterPage`/`AdminPage`; the refactor and the restyle must not share a diff), and
`theme-presets.md`, which is the *next* idea on top of this one: the tokens landed here are what
makes a preset a data change instead of a restyle.
**Introduces:** `apps/web/src/theme.ts` rewritten as tokens (§3), a `PageContainer` (§5), a `Tag`
component that replaces most `Badge` usage (§4), `lib/ui/role-icons.ts` + `lib/ui/rank-emblem.ts`
(§6), and an icon vocabulary module (§6.4).

## 1. The idea

The current UI is Mantine's defaults with one teal ramp on top: teal `brand`, a 56 px header with a
row of nav buttons on the left, `Badge` pills for every fact, tables edge to edge, and Inter
everywhere. It works and it is legible — it just doesn't *feel* like anything. This idea is a
presentation-only rework:

1. **Palette → League's own colours, with violet/pink leading.** Arcane violet→magenta as the
   primary (`brand`), gold as the single highlight, hextech cyan for informational/reference facts,
   Noxus red for danger. Dark is the only scheme (as today). Per-user presets are a separate idea
   (`theme-presets.md`) — this one ships exactly one palette.
2. **Fewer pills, and no pill that is just a word.** A `Badge` stays for *state*; labels become
   text, small square tokens, or icon + text.
3. **Real League art where it means something.** Position/role icons, ranked emblems for tier +
   division, champion icons (already there), item/objective icons later.
4. **One centred column.** Every page sits in the same `PageContainer`, centred, never edge to edge.
5. **Mobile is designed, not tolerated.** The page keeps working at 360 px because someone
   *decided* what it looks like there, not because Mantine shrank it (§5.1).
6. **Icons instead of, or beside, words** — a check mark on "saved", a small icon beside a nav
   label, an emblem instead of "Gold II".

Hard rule for the whole idea: **this is a skin, not a rewrite.** No route, query, guard, form or
business rule changes. If a patch needs a `.ts` file from `lib/` that isn't a pure presentation
mapping, it is not this idea.

## 2. What is wrong today, concretely

Inventory, so the rework has a checklist instead of a vibe:

| Where | Today | Why it reads as "generic" |
| --- | --- | --- |
| [`theme.ts`](../../../apps/web/src/theme.ts) | one 10-step teal ramp (`#e6fcf5` → `#087f5b`), `defaultRadius: 'md'`, Inter | one hue for everything = no hierarchy; the ramp is Tailwind's teal, not a design decision |
| header [`AppLayout.tsx`](../../../apps/web/src/components/AppLayout.tsx) | 56 px, nav as `Button variant={active ? 'light' : 'subtle'}`, patch chip + avatar on the right, content full width | the nav is three buttons that look like actions; the eye has no anchor; the page below is not aligned to the header |
| [`Badges.tsx`](../../../apps/web/src/components/Badges.tsx) | `RoleBadge` (fixed `w={64}`), `MainBadge`, `UnverifiedBadge`, `StatusBadge`, `RankBadges` | 5 pill types on one roster row; a fixed-width pill is a pill that truncates; role encoded as a Mantine colour name (`TOP: 'red'`, `MID: 'blue'`) that means nothing |
| [`PatchStatus.tsx`](../../../apps/web/src/components/champions/PatchStatus.tsx) | another `Badge`, in the header | a reference-data fact competing with the page's title for attention |
| [`WeekPlannerPage.tsx`](../../../apps/web/src/pages/WeekPlannerPage.tsx) | `maw={980}`, a `SegmentedControl` above a week switch above a grid | three stacked "what am I looking at" controls, two of them pills |
| [`RosterPage.tsx`](../../../apps/web/src/pages/RosterPage.tsx) / [`AdminPage.tsx`](../../../apps/web/src/pages/AdminPage.tsx) | `Stack`, no max width; `Badge`s inside table cells; `Table.ScrollContainer minWidth={640…820}` | at 2560 px the table stretches into unreadable line lengths; the `minWidth` hack is a symptom of the same thing |
| [`ProfilePage.tsx`](../../../apps/web/src/pages/ProfilePage.tsx) | `maw={640}` | the only page that is centred — three different layout conventions across five pages |
| `apps/web/src/**` | zero CSS files; every colour is a Mantine name string (`'brand'`, `'grape'`, `'teal'`, …) | colours are chosen per call site, so "the accent" is five different things |
| mobile, app-wide | **one** responsive declaration in the whole SPA: `visibleFrom="xs"` on the username ([`AppLayout.tsx:73`](../../../apps/web/src/components/AppLayout.tsx)). No `useMediaQuery`, no breakpoints, no burger/drawer | "works on a phone" currently means "nothing broke". See §5.1 |

## 3. The palette

League's visual identity is not one colour; it is a small set of **factions** used semantically. The
trap is using all of them decoratively — that is a rainbow, and it is exactly as anonymous as the
single teal ramp. So: **one family carries identity, one carries highlight, two carry meaning.**

**Violet and pink are the same family, not two.** That is the whole trick: a single `brand` ramp
that runs violet at the mid steps (the button fill, the active nav, the focus ring) and magenta/pink
at the light end (hover, glow, the "alive" edge). Two separate families would make every screen a
fight over which one wins; one ramp that shifts hue reads as *one* identity with depth.

| Token | Maps to | Mantine name | Used for |
| --- | --- | --- | --- |
| Arcane violet → pink | `--lol-primary` | `brand` (rewritten ramp) | primary buttons, active nav, focus ring, links, "current" states |
| Arcane gold | `--lol-gold` | `gold` | the one highlight per screen: the primary CTA's edge, the patch chip when current, a "main" marker |
| Hextech cyan | `--lol-info` | `cyan`/custom `info` | informational and reference facts (patch chip, levels, counts) and second-class emphasis — deliberately *not* interactive |
| Noxus red | danger | `red` (Mantine's) | destructive actions, errors, disabled/lost |

Why violet leads and not the client's blue-gold: the League client is hextech blue because it is a
*store*. Violet/magenta is the Arcane/void lens — it reads as League without being a copy of the
client, and it is the palette that makes gold and cyan pop. Say this out loud so the next person
doesn't "correct" it back to blue.

Decisions to write down while implementing:

- **The violet ramp is tuned for a dark surface, not taken from Tailwind.** Violet at 600–700 on
  `#0b0a12` is where a fill still passes contrast; the light steps are magenta so hover reads as
  *heat*, not as a different colour.
- **Pink is fill, not type.** Above ~18 px semibold it is fine; as small text it drops under 4.5:1
  and the whole screen turns muddy. Small text gets the violet mid-steps or `dimmed`.
- **Danger must survive next to the primary.** Violet/pink and red are the pair that red-green
  colour-blindness does *not* separate for you: a destructive button next to a primary one needs an
  icon or a word, not just a hue. This is the one place the "never hue alone" rule is load-bearing
  rather than polite.

Decisions to write down while implementing:

- **Backgrounds are not flat `#1a1b1e`.** A violet-black base (`#0b0a12`-ish) with a slightly
  lighter surface (`#151222`-ish) and a 1 px low-contrast border is what makes the violet read as
  *light* instead of as a grey button. The base is tinted toward the primary on purpose: a neutral
  grey-black under a violet accent is what makes it look like a default theme. This is a `Card`/
  `Paper` `defaultProps` change in `theme.ts`, not a per-page change.
- **One accent per screen, by rule.** If a screen needs gold *and* red *and* cyan, the screen has
  a hierarchy problem; fix that instead of the palette. Violet is the default *which is why it does
  not count as an accent* — accents are what you spend on top of it.
- **Never rely on hue alone** for meaning: red/green must also carry an icon or a word (the planner
  already has this problem — see `availability` cells). Colour-blind safety is a `Tag` prop, not a
  wish.
- **Contrast target:** body text ≥ 4.5:1, large text ≥ 3:1 on the new background. Riot's own palette
  is not contrast-checked; ours has to be. The ramps get tuned, they are not copied.
- **Light mode: no.** `defaultColorScheme="dark"` stays, and `theme.ts` does not gain a light ramp
  it would have to keep in sync. Say this out loud so nobody "fixes" it later.

Ramps live as `MantineColorsTuple`s in `theme.ts` (that file is the whole restyle's single source of
truth, which is already its stated job: *"swap the ramp to restyle the whole app"*).

## 4. The pills

`Badge` is Mantine's *label with a filled background*. We use it for two different things, and that
is why it looks cheap: a 40-pill page has no focal point, and a pill around the word "main" is
chrome around a fact that could just be written differently.

Three rules:

1. **A pill is for a state, not for a label.** "disabled", "unverified", "past week", "no team" —
   borderline, but defensible. "main", "Gold II", "TOP" — not a state.
2. **A pill is never the only carrier of the information.** It can be *an* encoding (tone + icon),
   the text stays.
3. **No fixed widths, no `w={64}`.** A pill sized to its text is the only kind that survives a
   label change or a translation.

Replacement vocabulary — one component, `Tag`, with three shapes and a `tone`:

| Shape | Looks like | For |
| --- | --- | --- |
| `inline` | icon + text, no background | role, rank, patch, account marks — the default |
| `chip` | 1 px border + faint tone tint, small radius (`sm`) | states that must be scannable in a table row |
| `marker` | 4 px coloured left edge (or a dot) + text | "main", "captain", membership state — colour without a box |

`tone` is an enum (`primary | gold | danger | info | success | muted | neutral`), not a Mantine colour string
at the call site. That single change is what stops `'grape'` vs `'violet'` vs `'pink'` drifting:
`Tag` maps tone → colour tuple in one place, and `lib/ui/tone.ts` is a pure function a unit test can
pin.

`RoleBadge` becomes `RoleTag` — **and it stops being a badge**: the position icon plus the role word
(`TOP`), `inline`, no box. The icon is the point; a coloured rectangle around "MID" never was.

## 5. Layout: one centred column

The ask was "everything centred, ~60 % of the screen, not edge to edge". The instinct is right; the
number needs a defensible version, because on a 1366 px laptop 60 % is 820 px and on a 2560 px
monitor it is 1536 px — the *same percentage* gives a different reading experience. What is actually
standard is a **max-width in `rem`/`px`, centred**:

- App content containers in the wild: **1140–1320 px** (Bootstrap `xl`/`xxl`), NICE Design System's
  default page width **1170 px**.
- Continuous text: **45–75 characters per line**, ~66 ideal; Tailwind's `max-w-prose` is `65ch`.
  ([web.dev](https://web.dev/learn/design/typography),
  [Baymard](https://baymard.com/research-articles/line-length-readability),
  [Bootstrap containers](https://getbootstrap.com/docs/5.2/layout/containers/),
  [Tailwind max-width](https://tailwindcss.com/docs/max-width))

So the rule, stated in a way that holds on every screen:

```text
PageContainer sizes (centred, mx="auto", w="100%")
  narrow   640px   auth, profile, single-card forms      ← 45–75 chars of prose
  default  72rem  (≈1152px)   every normal page          ← ≈60 % of 1920, 100 % of a laptop
  wide     88rem  (≈1408px)   planner grid, wide tables  ← the exception, not the default
```

- `72rem` is the answer to "60 %": on a 1920 px monitor that is 60 %, and it is *also* the right
  width at 1366 px (where 100 % of a 1366 px viewport minus gutters is already close to it).
- **`wide` must be justified per page** and the justification gets a comment. The availability grid
  is genuinely a matrix and earns it; the roster table probably does not — dropping
  `Table.ScrollContainer minWidth` and letting the table breathe inside `default` is the better fix.
- **The header uses the same container.** Otherwise the page content is centred and the logo/nav is
  not, and the whole thing reads as misaligned. Header, main and footer share one container
  component; the header's inner `Group` gets its `max-width` from it.
- **The shell becomes one component** (`AppLayout`) with the nav as *tabs*, not buttons: an underline
  or a left 2 px marker on the active item, same height as the header, no filled pill for the active
  state. Nav is a place, not an action — it should not look pressable in the same way a button is.
- **Mobile:** the container collapses to `100%` with a 16 px gutter — and that is stated as
  `min(100% - 2rem, 72rem)` so the centred column and the gutter are one rule. The rest of mobile is
  §5.1, because it is not one line of CSS.

### 5.1 Mobile: today it is a side effect, not a design

The honest state: the app is desktop-shaped and **has never been designed for a phone**. It mostly
survives one, which is why nobody has looked at it. That is exactly what this idea has to change,
or the rework ships a pretty desktop and the same accidental phone.

| Surface | What happens at 360 px | Verdict |
| --- | --- | --- |
| Header | team switcher + up to 3 nav buttons + patch chip + avatar in a single 56 px row | wider than the screen; only one element (`visibleFrom="xs"`) is aware of width at all |
| Roster / admin | `Table.ScrollContainer minWidth={820\|640\|620}` | an inner horizontal scroll inside a page that also scrolls, with the actions column off-screen |
| Planner | `COLUMNS = 46px repeat(7, 1fr)`, `ROW_HEIGHT = 16` ([`WeekGridFrame.tsx`](../../../apps/web/src/components/planner/WeekGridFrame.tsx)) | ~40 px day columns; a half-hour cell is 16 px tall — below WCAG 2.2's 24 px target floor, and impossible to paint with a thumb |
| Tooltips | `Tooltip`, `title` on the champion placeholder | hover-only information does not exist on touch |
| Long labels | team names, `weekHeading`, member names | no `truncate`, no defined wrap point |

The rules, so the patch is reviewable against something:

1. **Breakpoints are declared once**, in `theme.ts` (`xs 36em`, `sm 48em`, `md 62em`, `lg 75em`,
   `xl 88em`), and the shell/container read them. No page invents its own `px`.
2. **The nav is a declared mobile pattern, not shrinkage.** A burger opening a `Drawer`, with the
   team switcher and the avatar staying in the bar — or a bottom bar capped at four items. The
   drawer is the recommendation: there are more destinations than a thumb bar wants, and the team
   switcher needs a home (open question 5).
3. **A table gets a mobile shape, not a scrollbar.** Roster and admin become a list: role icon,
   name, rank emblem, and the row's actions in a `Menu`. Horizontal scrolling stays a last resort
   for the justified `wide` grid, never the mobile story.
4. **The planner is the one real mobile problem, and it is allowed to look different.** One day at a
   time, 30-minute rows at ≥ 28 px, a day pager (swipe is a bonus, not a requirement); the
   seven-column week stays the desktop view. Critically: **the difference is data, not a second
   grid** — `WeekGridFrame` takes `visibleDays: number[]` and `COLUMNS` becomes a pure
   `columnsFor(days)`, so the geometry stays in `lib/planner` and stays unit-tested. A copy of the
   grid that drifts from the original is the failure mode to avoid.
5. **Tap targets ≥ 44 px**, never under 24 px (WCAG 2.2 SC 2.5.8). `size="xs"` buttons in dense
   rows are a mouse affordance: on mobile the *control* changes (row → menu), not just its padding.
6. **No hover-only information.** Every tooltip needs a visible label or a tappable popover on
   touch — which is the same requirement §6.4 already puts on icons (text neighbour or
   `aria-label`).
7. **Nothing is designed below 360 px.** Check 360 and 390 px portrait and 740×360 landscape.

Verification caveat, stated so nobody pretends otherwise: happy-dom cannot prove layout. The
provable part is the pure geometry (`columnsFor(days)`, the visible-day list, `PageContainer`'s
sizes); the rest is a resize checklist plus a 390 px screenshot next to the 1920 px one in the
patch report (§8).

## 6. Icons and League art

The goal is "more life", and the cheap way to get it is one icon per fact, chosen once, mapped in
data. Scattered `<IconFoo />` in JSX is how icon vocabularies rot.

### 6.1 Position / role icons

Riot's five position glyphs (top, jungle, middle, bottom, utility). Candidates, **to verify at
implementation, not guessed into code**:

```text
raw.communitydragon.org/<patch>/plugins/rcp-be-lol-game-data/global/default/assets/…   position icons
raw.communitydragon.org/<patch>/plugins/rcp-fe-lol-…/global/default/…                  champ-select svgs
```

The mandate from `hexserve-champion-data.md` §7 applies unchanged: **a missing asset is a
placeholder, never a throw.** If the position icon 404s, `RoleTag` renders the role word alone.
`lib/ui/role-icons.ts` maps `Role → { src, label }` and is a pure module (unit-tested: all five roles
present, no `undefined`, unknown role falls back to text).

### 6.2 Rank emblems (tier + division)

Ten tiers × four divisions is not forty assets — Riot ships **one emblem per tier** plus a division
marker, and the emblems are the recognisable part. So:

- `RankTag` = emblem (tier) + "Gold II" text + queue word, `inline`.
- Master/Grandmaster/Challenger have **no division** — `rankLabel()` already enforces that
  (`lib/profile/rank.ts`); the emblem path must be derived from the same `Tier` union so a fake
  "Challenger IV" cannot get a crest either.
- `TIER_COLORS` survives as the *fallback* when the image fails to load, so a broken asset still
  reads as "Gold".

### 6.3 Champion icons

Already correct (`ChampionIcon`/`ChampionLabel`, `hexserve-champion-data.md`). No change beyond
sizing and the `radius` becoming a token.

### 6.4 Icon vocabulary for text

A small table in `lib/ui/icons.ts` (or a single `iconFor(kind)` function):

| Fact | Icon | Where |
| --- | --- | --- |
| saved / verified | `IconCheck` | forms, account rows |
| unverified | `IconAlertTriangle` | account rows |
| main account | `IconStarFilled` (gold) | account rows |
| captain | `IconCrown` (gold) | roster, admin |
| disabled | `IconBan` | admin |
| past week / history | `IconHistory` | planner |
| patch current / stale | `IconClock` vs `IconRefresh` | `PatchStatus` |
| sub / coach | `IconUserPlus` / `IconWhistle` | roster |

Accessibility, because this is the part that gets forgotten: an **icon beside text is
`aria-hidden`** (the text already says it); an **icon-only** control needs `aria-label` and a
tooltip, never a title alone (invisible on a phone — same rule `ChampionIcon` already follows).

### 6.5 The legal box, stated once

League art in a fan project is allowed under Riot's fan-project policy, but it is **non-commercial**
and must not imply Riot endorses or runs this site: no Riot logo as *our* logo, no "official", no
merch, and the note in the footer that League of Legends is Riot's property. This is a decision, not
a footnote — it constrains "use the League icons" to "use them **as labels**, not as branding".

## 7. What does **not** change

- No route, query key, endpoint, guard, migration, DTO or business rule.
- The planner's grid logic (`lib/planner/*`), `api-result.ts`, `badges.tsx`-style mappings: these are
  already plain modules *because* they are testable, and that stays true. Restyling must not move
  logic into components. The one permitted addition is the `visibleDays` parameter of §5.1 — a
  geometry input, still pure, still unit-tested, still the only place that knows the week's shape.
- The dark-only scheme, Inter as body font (a display font is a separate, later idea).
- `bun run test` / `test:db` / `typecheck` / `check` staying green.

## 8. Verification

Presentation work has no integration test, so its proof is (a) the pure modules it adds, (b) a
checklist a human walks:

1. **Pure modules get unit tests** (no DOM): `tone.ts`, `role-icons.ts`, `rank-emblem.ts`,
   `PageContainer`'s size map, `iconFor()`. This is the same line `web-architecture.md` draws —
   mappings are code, JSX is not.
2. **One component test where behaviour exists**: `Tag` renders the tone class/prop and marks
   decorative icons `aria-hidden`; `RankTag` shows "Challenger" with no division
   (`test/components/ui/tag.test.tsx`).
3. **Visual checklist per page**, at 1366 px and 1920 px: contents centred and equal left/right
   gutter; header aligned to content; one accent per screen; no pill wider than its text; every icon
   has a text neighbour or an `aria-label`; no horizontal scroll except the justified `wide` grid.
4. **The same checklist at 360 px and 390 px**, plus: header fits one row without clipping; the nav
   is reachable (burger/drawer or bottom bar); no table scrolls sideways as its mobile story; every
   target is ≥ 44 px; every tooltip's fact is also visible or tappable; the planner is usable with a
   thumb. A page that only passes (3) is not done.
5. **Screenshot before/after** in the patch report — the diff of a restyle is unreadable, the
   pictures are the review. Desktop *and* one phone width, side by side.

## 9. Slices (one patch, one commit, in this order)

Deliberately small: this is the largest visual change in the project and the review rhythm in
`AGENTS.md` is one idea per patch. Each slice is independently green and mergeable.

| # | Patch | Touches | Red until |
| --- | --- | --- | --- |
| 1 | **Tokens**: rewrite `theme.ts` — violet→pink `brand` ramp, gold, cyan, red; surface + border, radius, `Tag` colour mapping | `theme.ts`, `lib/ui/tone.ts` + test | nothing (everything inherits) |
| 2 | **Shell + container**: header aligned to a centred container, nav as tabs, `PageContainer` | `AppLayout.tsx`, new `components/layout/PageContainer.tsx` | pages not yet using it |
| 3 | **`Tag` + kill the pills**: `Badges.tsx` → `RoleTag`/`RankTag`/`StateTag`; delete `w={64}` | `Badges.tsx`, `Tag.tsx`, roster/admin/planner call sites | — |
| 4 | **Icons**: `role-icons.ts`, `rank-emblem.ts`, `iconFor()`; `PatchStatus` moves out of the header | `lib/ui/*`, `PatchStatus.tsx`, header | missing asset = placeholder |
| 5 | **Page-by-page width + typography**: roster, admin, planner, profile, auth pages onto `PageContainer` | one page per patch if needed | — |
| 6 | **Mobile**: declared breakpoints, nav drawer, roster/admin list shapes, planner day view (`visibleDays` + `columnsFor`) | shell, `WeekGridFrame.tsx`, `lib/planner/*` + test | — |

Slices 1–2 are invisible-but-everywhere; 3–6 are the ones you can look at. Do not merge 1+3. Slice 6
is deliberately last: it is the largest behavioural-surface change (the planner's shape) and it is
much cheaper once the container and the tags are settled. It is also the one slice that can be split
per page without hurting anything.

## 9.1 Decided while implementing (slice 6, 2026-12)

- **Mobile is a first-class target** (open question 6): slice 6 is real design work, not a media query.
- **Nav is a burger → `Drawer`** (open question 5), below the declared `md` breakpoint; the mobile
  bar is **burger · team · profile** — the burger is the leftmost element, the team switcher sits
  centred in the bar, the avatar menu stays right. The drawer holds the destinations only. The
  icon-collapse media-query hack is gone — the header no longer shrinks the tabs. The drawer is
  content-width (`fit-content`, min 200px, max 85vw), not the default ~75vw.
- **Nav destinations are data**: `lib/ui/nav.ts` (`navItems(base, isAdmin)`) feeds both the header
  tabs and the drawer, so they cannot drift; unit-tested.
- **Roster/admin below `md`**: the table is not rendered — a list replaces it (primary line +
  row Menu; secondary facts live in the Menu). The invite's derived state (`inviteState` +
  `INVITE_TONES`) lives in `lib/team/invites.ts`, read by both the table and the list, so the two
  shapes cannot disagree about a state.
- **Planner below `md`**: day view is the default, day tabs + prev/next, tap toggles a cell;
  geometry stays pure (`visibleDays` + `columnsFor(days)`).
- **Tooltips below `md`** become tappable popovers — no hover-only information.

## 10. Open questions (for the human, not the implementer)

1. **How far does "rework" go?** Skin only (this doc) or is there also a *structural* change in mind
   (a home page, a left rail, cards instead of tables)? The latter is `team-home.md` and should be
   its own idea — mixing them makes both unreviewable.
2. **Position icons vs. text:** icon-only in the roster table (compact, needs a tooltip) or icon +
   word (wider, unambiguous)? Recommendation: icon + word in the table, icon-only once
   `team-home`'s roster-by-role cards exist.
3. **Logo / wordmark:** does the team get one? A rework without a mark still looks like a template,
   and a mark is the one asset we cannot borrow from Riot (§6.5). If yes, decide now whether it has
   to survive a palette switch (`theme-presets.md` §9.2).
4. **Own art vs. Riot art:** if Riot's asset paths turn out to be unstable, do we vendor the five
   position glyphs and ten tier emblems as small local SVGs (licence note required) or accept
   placeholders when they move?
5. **Mobile nav: drawer or bottom bar?** Recommendation is the drawer (destinations outnumber a
   thumb bar, and the team switcher needs to stay reachable), but a bottom bar with four items is
   the more app-like feel if that is the goal — it is a taste call, not a technical one.
6. **Is mobile a first-class target or a "must not be broken"?** This doc assumes the former: the
   roster/admin list shapes and the planner's day view are real design work, not a media query. If it
   is only the latter, slice 6 shrinks to the drawer plus a max-width — and the planner stays
   unusable on a phone, which should then be said out loud instead of discovered.

## 11. Redesign — Hextech Console (2026-12-19, supersedes the skin-only constraint)

This section records the direction chosen from the throwaway design lab. The lab has been removed;
§11.1 onwards is the production Hextech Console. A and B were removed — C is the only direction.

> **Scope change:** the owner explicitly dropped §1's "skin, not a rewrite" rule for this direction.
> Structure and layout may change freely; **routes, queries, guards, forms and business rules still
> do not.** Every piece of data keeps coming from the existing hooks, and existing pure `lib/`
> logic stays pure. The redesign is the visual/system layer of `ui-rework`, not a behaviour change.

### 11.1 The direction

- **Console, not dashboard.** A sticky top command bar (team crest + wordmark, nav tabs, team
  switcher/avatar) over flat, dense, readable surfaces. Surfaces are quiet; identity comes from
  violet→magenta accents and one small set of semantic colours.
- **Flat surfaces, accent gradients.** Gradients are reserved for identity/interactive accents
  (crest, primary CTA, avatars, active tab underline, selected-row wash, active segment). Cards,
  panels, tables, inspector, side cards, metric cards and planner cells are **flat tints**.
- **Glow rule (strict focal set).** A halo exists only on things that are active/current/primary:
  primary CTA, active tab underline, selected table row, planner playable-window outline, crest,
  avatar ring, status dots — all restrained (roughly half the earlier strength). No text-shadow, no
  card/panel hover halo, no ambient animation, no decorative glows. Every other element uses border
  or fill contrast.
- **Background** = `#07080f` + faint 48px grid (`rgba(120,140,200,0.032)`) + one static
  low-opacity violet radial wash top-right. No drifting aura.
- **Never hue alone** for meaning: danger/success/warn also carry a word/letter; icons beside text
  are decorative, icon-only controls need `aria-label`.

### 11.2 Tokens (single source of truth)

The design lab's CSS variables/hex values consolidate to these slots in the port (`tokens.css` +
`theme.ts` mapping; `lib/ui/tone.ts` stays the tone vocabulary):

| Slot | Value | Use |
| --- | --- | --- |
| `--surface-0` | `#07080f` | page background |
| `--surface-1` | `#0b0f1a` | tables, planner card, large containers |
| `--surface-2` | `#0c111d` | panels, inspector, side cards, match/pool cards |
| `--surface-3` | `#0f1524` | metric/raised strip |
| `--border-subtle` | `rgba(120,140,200,0.10)` | table row lines, internal dividers |
| `--border` | `rgba(120,140,200,0.14)` | card/panel/input outline |
| `--border-strong` | `rgba(120,140,200,0.22)` | hover/selected outlines |
| `--text` | `#f4f7fd` | primary text |
| `--text-soft` | `#c4d0e4` | table values/secondary |
| `--text-muted` | `#8fa1bd` | labels, crumb, meta |
| `--text-faint` | `#6f7d94` | table headers, micro labels |
| `--violet` / `--violet-bright` | `#7c3aed` / `#c167f2` | primary interactive, focus, active bars |
| `--magenta` / `--pink` | `#e85bd0` / `#e07fe8` | gradient end, avatar/cell accents |
| `--primary-gradient-start/mid/end` | `#6d28d9` / `#7e22ce` / `#a21caf` | primary CTA + crest gradient, contrast-checked for white text |
| `--cyan` | `#4ee0d4` | informational/reference, playable window |
| `--gold` | `#d3b477` | main account, captain, accent highlight |
| `--success` | `#69db9a` | win/complete |
| `--danger` | `#ff9b9b` | delete/loss text; `--danger-soft #ffb3b3` for warnings; `--danger-strong #ef4444` for saturated low-winrate text |
| `--side-blue` / `--side-red` | `#8fb8ff` / `#ff9b9b` | Blue/Red side labels |

**Typography** (self-hosted, no runtime Google Fonts dependency in production):

- UI/body: **Space Grotesk** (400/500/600/700) — replaces Inter.
- Numerals, timestamps, codes, counts: **IBM Plex Mono** (400/500).
- Crest monogram only: **Chakra Petch** 700 (optional; drop if crest becomes an SVG/team mark).
- Scale: page title 32/1.1 600 (mobile 26); section/detail title 24/1.2 600; metric value 24/1.15 600;
  panel value 17/1.3 600; body 13/1.5; soft body 12/1.55; small 11/1.4; micro label 10 uppercase
  tracking .14em; tags 10 uppercase tracking .08em; mono 10–12.
- Line heights: headings 1.1–1.2, body 1.5–1.6.

**Shape and spacing**: radii 6 (tags/small buttons), 8 (glyphs, pills), 9–10 (buttons, chips, inputs),
12–14 (cards/panels), 16 (planner/pool card), 999 (pills/help trigger). Spacing steps 2/4/6/8/10/12/14/
16/18/24/28/32. Desktop page padding `28px 32px 130px`, mobile `18px 14px 120px`; gaps 14 between
cards, 18 between grid columns. One content column: `max-width: 1240px` (~77.5rem) for all team pages
(header and main share it); auth keeps the narrow `40rem` column, and profile uses the default column so the account row fits one line and its forms spread across the panel. Breakpoints stay the
existing `theme.ts` values (`xs 36em`, `sm 48em`, `md 62em`, `lg 75em`, `xl 88em`); `md` is the
mobile/desktop split.

**Motion**: transitions 120–180ms ease on color/border/transform; hover may lift 1–2px but adds no
halo; status-dot pulse is the only loop and is disabled under `prefers-reduced-motion`.

### 11.3 Component vocabulary (what the port builds)

- **Command bar (`Topbar`)**: sticky 60px, blurred near-black, crest + wordmark, center-left nav tabs
  with violet→magenta underline (the active tab's only halo), right side team switcher/avatar menu. No search or notification chrome until those
  features exist. Mobile: menu trigger + drawer
  holding the same `navItems()` destinations, team switcher/avatar in the bar.
- **Page header**: crumb (`Team / Page`), 32px title, right-side status pill + one primary CTA; overflow
  menus for secondary page actions.
- **Metric strip**: 2×2 on tablet, 4-up desktop, flat `surface-3`, accent icon tile, 10px uppercase
  label, 24px value, dim meta; no halo/hairline.
- **Data table**: flat `surface-1`, uppercase micro headers on `surface-2`, 13px rows, hover tint,
  selected row = violet wash + 3px left bar + restrained inner glow; numbers/ranks in mono; shared
  `matchGames`/`enemyTable` modifiers.
- **Inspector / side card**: `surface-2` panel, muted uppercase labels, avatar rings only on the
  selected-person/stat avatar, divider-separated blocks, ghost/danger actions at the bottom.
- **Pools board**: one column per person in role order (header: role glyph + role label + player
  name + count), three bands (Main / Situational / Blind-pickable), 56px square champion chips with
  images, dashed empty slot, `?` help button with hover/focus popover legend (no always-open
  selected-champion panel). Drag/reorder behaviour and data come from existing pool modules.
- **Planner**: desktop week grid 09:00 → 00:00 in 30-minute rows (mono time labels on the hour plus
  00:00 end tick), painted cells flat `--violet`, playable windows drawn as **one connected
  outline** (continuous cyan side borders + tint + rounded start/end, bridging the 3px row gap),
  side cards for windows/missing/autosave, legend. Mobile keeps the existing day-view geometry
  (`visibleDays` + `columnsFor`); row height ≥ 28px there.
- **Matches**: Bilanz metric strip, left matchday list (upcoming + past with outcome tags), right
  detail card: type/Bo tags + draft link pill, `vs. Opponent` title with H2H tag, games table with
  result letter/side/note/VOD anchor (`Watch from HH:MM ↗` when the note has a timestamp), enemy
  roster table (role glyph + label, `Name#TAG`, op.gg + DeepLoL links built by the existing shared
  helper; op.gg multisearch link at header; coach/no-account rows show `—`), match note, actions.
  No champion on the enemy row — enemy picks are per game only.
- **Stats**: metric strip + 2-column player stat cards (avatar, role, winrate + bar, games/wins/
  losses, champion pills).
- **Buttons & links**: one filled gradient primary per view; ghost/secondary bordered; danger ghost
  red text/border; text links (profile/draft/VOD/multisearch) use violet-soft text with hover
  underline or tinted pill for draft.
- **Overlays/forms**: keep Mantine's accessible `Menu`, `Modal`, `Drawer`, `Select`, `Notifications`
  and inputs, restyled via the same tokens (no custom re-implementation of focus trapping/portals).

### 11.4 Accessibility and interaction rules

- `:focus-visible` ring `2px solid var(--violet-bright)` with `2px` offset on every control; never
  remove outlines without replacement.
- Touch targets ≥ 44px on mobile; dense `size="xs"` controls become row menus on mobile (existing
  pattern preserved).
- No hover-only facts: every tooltip becomes visible text or a focus-within/tappable popover
  (the Pools `?` panel is the pattern: `:hover` + `:focus-within`).
- Contrast target: body ≥ 4.5:1, large ≥ 3:1. Documented pairs measured on `#07080f` /
  `#0b0f1a`: text `#f4f7fd` ≈ 17:1, muted `#8fa1bd` ≈ 7.5:1, violet `#c167f2` ≈ 6:1, cyan `#4ee0d4`
  ≈ 12:1, gold `#d3b477` ≈ 10:1, danger `#ff9b9b` ≈ 8.5:1, success `#69db9a` ≈ 11:1. `--text-faint`
  `#6f7d94` is only for micro/uppercase labels; verify each new pair with the pure contrast helper.
- `aria-hidden` on decorative icons; `aria-label` on icon-only controls; `title` never the only
  carrier of a fact. Danger actions keep a word/icon, never hue alone.

### 11.5 Port architecture

- **Tokens first**: a pure `lib/ui/palette.ts` (hex constants + contrast helper) feeds both
  `styles/tokens.css` (custom properties) and Mantine's `theme.ts` (`colors`/`brand`, `fontFamily`,
  `defaultRadius`, `Paper`/`Card`/`Table` defaults). `lib/ui/tone.ts` maps tones to the new tokens.
  Unit test: contrast of every documented text/surface pair; palette/tone snapshot-free assertions.
- **Custom layout/surface components in CSS Modules** for the console shell, cards, tables,
  inspector, metrics, pools/planner/matches compositions; Mantine stays for overlays, forms,
  menus, drawers and notifications (themed by tokens). Icons stay `@tabler/icons-react` + existing
  `lib/ui/icons.ts`, role icons/emblems stay as they landed in `ui-rework` slices 4a/4b.
- **No logic moves into components**: planner window geometry (`windowSpan`/connected-window flags,
  09:00–00:00 boundaries, day view columns) and pool/match presentation mappings go into pure
  `lib/` modules with unit tests; pages keep existing hooks/mutations/queries untouched.
- **Fonts**: self-host via `@fontsource-variable/space-grotesk` + `@fontsource/ibm-plex-mono`
  (and optional `@fontsource/chakra-petch`) imported in `main.tsx`, or vendored woff2 under
  `apps/web/public/fonts` — see open question 1.
- **Design lab removed**: once the port landed, the prototype folder, dev route and `prototype`
  script were deleted; the console components are the only implementation.

### 11.6 Port slices (one patch, one review, in order)

Each slice is independently green (`bun run test`, `bun run typecheck`, `bun run check`; `test:db`
not needed unless the API is touched — it must not be), reviewed before the next starts. Update
this doc's status and `docs/backlog.md` when a slice lands. Screenshots at 1920/1366 + 390 for each
visual slice.

| # | Slice | Files / scope | Tests first (seams) |
| --- | --- | --- | --- |
| 1 | **Tokens + fonts** | `lib/ui/palette.ts`, `styles/tokens.css`, `theme.ts` mapping, `main.tsx` font import (or `index.html` link) | `test/lib/ui/palette.test.ts`: contrast pairs + tone→token map |
| 2 | **Shell** | `AppLayout` → command bar, crest/wordmark, tabs, team switcher/avatar, mobile drawer; `PageContainer` 1240px/narrow; remove old header CSS | `app-layout.test.tsx`, `app-layout-drawer.test.tsx` updated: tabs active, drawer destinations, 44px nav, no API change |
| 3 | **Primitives** | `components/ui`: `Button`, `Panel/Surface`, `MetricCard`, `Tag` restyle, `HelpPopover` (focus-within), table wrapper, inspector shell | `tag.test.tsx`, `help-popover.test.tsx` (hover/focus reveals legend, aria), pure tone tests |
| 4 | **Roster** | Roster page on new table + inspector/row menu; mobile list unchanged in behaviour | `roster-page.test.tsx`, `roster-mobile.test.tsx` (mobile list still renders, no table) |
| 5 | **Planner** | 09:00–00:00 30-min grid, connected playable windows, flat painted cells, week/day views, controls row | pure `lib/planner/window-spans.ts` tests (start/end/mid flags, midnight edge, single-cell), `week-planner-page` + `week-planner-mobile` + `week-grid-frame` updates |
| 6 | **Pools** | Per-player columns (role + name header), bands, 56px chips, `?` legend popover, drag/context actions preserved | `pools-page.test.tsx` updates (column order, empty column, legend popover), `pool-columns` tests unchanged |
| 7 | **Matches** | Metric strip, matchday list + detail, games table, VOD anchors, enemy roster table with profile links/multisearch, draft link, H2H beside opponent, no bottom panels | `matches-page.test.tsx`, `matchday-page.test.tsx` updates (detail renders selected matchday, links target blank, no duplicate panels) |
| 8 | **Stats** | Metric strip + player cards, player stats page | `stats-page.test.tsx`, `stats-view` pure tests unchanged |
| 9 | **Admin + profile/auth/welcome/new-team** | Apply tokens/surfaces to remaining pages; fix dark-only meta/theme colors in `index.html` | existing page tests; auth-pages test |
| 10 | **Mobile + a11y sweep, cleanup** | every page at 360/390/740×360; focus-visible audit; remove prototype folder/route/script; update status to done | existing mobile tests; punch list in patch report |

### 11.7 Decisions confirmed (2026-12-19)

1. **Fonts** — install `@fontsource-variable/space-grotesk` and `@fontsource/ibm-plex-mono` (and
   `@fontsource/chakra-petch` only if the crest stays text); no runtime Google Fonts request.
2. **Widths** — 1240px default column for all team pages, narrow 40rem for auth; the old
   `wide` 88rem exception is dropped once the new pools board fits at 1240px.
3. **Prototype-only chrome** — remove the non-functional search pill and notification bell; they
   were decorative mockup elements, the app has no search/notification feature yet. Tabs + team
   switcher + avatar only.
4. **Crest** — generated team-name monogram (first letter) now; a real logo only if the team
   decides it wants one later.
5. **Mobile** — each page slice includes its own mobile shape; slice 10 is the cross-page audit only.

### 11.8 Decisions confirmed (slice 8 — Stats, 2026-12-20)

- **Layout**: player table, one row per player — role icon + label, name, winrate + bar, games, W/L, top 3 champions (topChampions by games, tiebreak winrate desc then champion id; `+N` remainder).
- **Expansion**: row click expands inline; accordion (one row open); slide down from above on open, slide up on close.
- **Metric strip**: Games, Winrate, W / L, Last played.
- **Header**: `PatchStatus` chip beside title; overflow menu keeps Refresh games + Tournament codes; `BackfillPanel` stays conditional.
- **Player detail page removed**: `/t/:slug/stats/:userId` and `PlayerStatsPage.tsx` deleted; old URL falls through to not-found. Expanded row holds champion table + that player's game log (`Load more`, `Enter a game` → `ManualMatchForm`).
- **Paging**: player log requests 10 games per page; champion table shows 15 with `Show more (N)` batches.
- **Caching**: player log `staleTime` 60 s, first page prefetched for every player once stats load.
- **Mobile (< md)**: compact player cards with tap-to-expand; the game log inside is the same table as desktop, scrolling inside its own container.

### 11.9 Decisions confirmed (slice 9 — Admin + profile/auth/onboarding, 2026-12-25)

- **Split**: 9a auth (login/join + `index.html` title), 9b profile, 9c onboarding (welcome/new-team/create-team), 9d admin shell + team settings, 9e admin lists; docs updated once after 9e.
- **Auth/onboarding**: `login` and `join` sit on a narrow `Panel` under a crest + “League Roster” wordmark (`AuthPanel`); welcome carries the same `BrandWordmark`; create-team is a narrow `Panel`. Login/join Continue-with-Discord and create-team Create team are console primaries; join error retry is ghost; welcome Continue is its one primary with `AccountsSection` Add account passed `addVariant="ghost"`.
- **Profile**: `ProfileSection` and `AccountsSection` are Panels with micro labels “Player details” / “League accounts”; Add account is the page's one primary, Set main ghost, Remove danger ghost. B11 (account row wrap/cramped) is intentionally left for its own bug patch.
- **Admin**: page title on the console scale; unavailable-team answer on a Panel; Team/Invites/Members sections are Panels with micro labels. Both **Save team settings** and **Create invite** are gradient primaries (owner override: Save must be visible). Desktop invites/members tables sit in `DataTable` shells; mobile `InviteList`/`MemberList` use flat surface-2 rows (no Mantine `Paper`); paths and dates are mono; inputs stay Mantine.
- **Button primitive**: `Button` gained a `loading` prop (disabled + `aria-busy` + spinner) used by the account, rename and invite actions.
- **Tests**: each slice landed with structural assertions in its existing page tests (console `data-variant="primary"`, no Mantine `Card`/`Paper`, wordmark/labels present, `index.html` title).

### 11.10 Decisions confirmed (slice 10 — mobile + a11y sweep, 2026-12-26)

- **Mobile layout**: wide tables scroll inside their own containers; the game log is the same table on mobile as on desktop; welcome sits in the shared `PageContainer` gutter; account rows wrap and add-account fields stay left-aligned; long team names truncate in the command bar.
- **Touch targets**: a global mobile rule raises buttons, inputs, options and segmented labels to a 44px minimum height/width.
- **Keyboard and focus**: a global `violet-bright` focus-visible ring; pool chip actions open with Shift+F10/ContextMenu, focus the first enabled item, move with arrows, and return focus on Escape; touch tap opens the same menu. Roster rows select with Enter/Space, champion picker navigates with arrows and adds with Enter, and the mobile avatar trigger has its own accessible label.
- **No hover-only facts**: `PatchStatus` details open on focus/tap; playable/availability cells expose range, count and window state in accessible labels; the H2H count and champion picker's already-in-list state are visible text.
- **Contrast, motion, tokens**: primary buttons and crest use darker contrast-checked gradient tokens; low win rates use saturated `--danger-strong`; the status-dot pulse stops under `prefers-reduced-motion`; matchday, welcome and winrate colours read palette tokens.
- **Cleanup**: the prototype folder, dev route and `prototype` script are removed; this doc and `docs/backlog.md` are closed.

