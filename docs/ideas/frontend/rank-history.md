# Idea — rank history and per-account trend

**Status:** idea, nothing implemented.
**Triage:** ready-for-agent
**Depends on:** `account-refresh.md` — it adds `leaguePoints` to the snapshot and refreshes accounts
after ranked games and at least daily. Without that, there is nothing new to record and no LP to
plot.
**Not the same thing as:** `account-refresh.md` itself. Freshness keeps the *current* badge true;
this doc keeps the *past*.

## 1. The idea

Every account already has a current rank; players want to see how it got there. On your own profile
page, expanding an account row shows that account's solo, flex and Ranked 5v5 progression: a small
hand-drawn SVG chart over a combined ladder score, plus a reverse-chronological list of the changes
(date, queue, rank badge, LP).

History is **change-only**: a row is written when a queue's tier, division or LP differs from that
queue's latest stored row. Idle days add nothing; the chart is a step timeline of observed changes,
not a daily diary.

## 2. What is stored

```text
rank_history
  id              text primary key
  riotAccountId   text not null references riot_account(id) on delete cascade
  queue           text not null check in ('solo','flex','ranked5')
  tier            text null check in TIERS        -- null = unranked
  division        text null check in DIVISIONS    -- null above Diamond and when unranked
  lp              integer null                    -- null when unranked
  recordedAt      timestamp with tz not null
  index (riotAccountId, queue, recordedAt desc)
```

- **One row per queue change**, never a combined row: solo may change while flex does not.
- **Unranked is a state.** A change from ranked to unranked writes a row with `tier/division/lp`
  null so the chart breaks its line instead of drawing a fake zero; a change back to ranked writes a
  normal row. If an account has never been ranked, it has no rows yet.
- **Written only on a successful refresh** (the all-or-nothing rule from `account-refresh.md`): a
  failed refresh writes neither the snapshot nor history. A periodic/daily refresh with no change
  writes nothing.
- **Kept forever**; no pruning job. With change-only rows this is a few dozen rows per season per
  queue at most.
- **Archived accounts keep their rows**; they are hidden because the profile no longer lists
  archived accounts, not because anything is deleted.
- **No backfill.** History starts when the feature ships; Riot does not expose past ranks.

The change decision is a pure function over the latest stored row and the new snapshot value, so it
is unit-tested without a database.

## 3. The ladder score (one number for the chart)

LP alone sawtooths across divisions (Gold I 80 LP → Platinum IV 20 LP), so the chart needs a
combined score. It is a pure function in `packages/shared`, unit-tested at every boundary:

```text
ladderScore({ tier, division, lp }):
  unranked / null                                          → null (gap in the line)
  IRON..DIAMOND (7 tiers × 4 divisions × 100 LP):
      tierIndex * 400 + (3 - divisionIndex) * 100 + lp     -- Iron IV 0 LP = 0
  MASTER | GRANDMASTER | CHALLENGER:
      2800 + lp                                            -- Master 0 LP = 2800
```

- Division order inside a tier is IV (lowest) → I (highest); the tiers below Master are Iron,
  Bronze, Silver, Gold, Platinum, Emerald, Diamond.
- Master, Grandmaster and Challenger are one continuous LP ladder: they share the `2800 + lp`
  score, while the stored tier still shows the actual badge (`MASTER` / `GRANDMASTER` /
  `CHALLENGER`).
- The UI keeps showing real badges and LP; the score is only for plotting and ordering points.

## 4. API

One owner-only read on the existing `/api/me/riot-accounts` routes:

```text
GET /api/me/riot-accounts/:id/rank-history    guard { auth: true }
→ rows grouped or flat: { queue, tier, division, lp, recordedAt }[]
```

- The route scopes by `userId = me.id` and a live account; another player's account id is a `404`,
  the same shape as the existing account routes.
- No team endpoint and no cross-player view: the profile is the only consumer and only the owner
  sees their accounts.
- No new write endpoint: history is written by the refresh job only, never by the browser.

## 5. UI — own profile only

On `/t/:slug/profile`, each account row gains an expand control. Expanded, it shows:

1. **Hand-rolled SVG chart** (no chart library): one polyline per queue that has history, plotted on
   the ladder score, with unranked rows breaking the line. A tiny pure scaling module turns
   `(timestamp, score)` points into SVG coordinates so it is unit-testable without a DOM. Legend
   labels the queues (Solo, Flex, Ranked 5v5); hover detail is optional because the list below
   carries exact values.
2. **Change list**, newest first: date, queue label, rank badge, LP — e.g. "Platinum IV · 20 LP ·
   2 Dec". LP appears for **all** tiers here, unlike the collapsed row which shows LP only for
   Master+ (per `account-refresh.md`).

- Mobile: the same two blocks stack vertically; the chart scales to the card width.
- Empty state: "No rank changes recorded yet." `welcome` reuses `AccountsSection`; the expanded
  history is a profile-page enhancement, and `welcome` may simply show the same expandable row or
  omit it while onboarding — decided at implementation without changing the data contract.

## 6. Decisions forced by this idea (grilling, 2026-12-25)

1. Purpose: **per-account rank trend** (not milestone-only, not a team timeline, not data-only).
2. Fields: **tier, division and LP** per queue; wins/losses stay out.
3. Sampling: **on change only**, per queue, written by the successful refresh.
4. Retention: **forever**.
5. Display: **own profile only**; expandable account row.
6. Trend view: **ladder-score chart + change list**; LP in history for all tiers, LP on collapsed
   row only Master+.
7. Chart: **hand-rolled SVG**, no new dependency.
8. Ranked 5v5 is a tracked queue from the start, alongside solo and flex.

## 7. Testing

- Unit: ladder score boundaries (Iron IV 0 = 0, division steps, Diamond I 100 ≈ 2800, Master 0 =
  2800, Master+ adds LP, unranked = null); change detection (same value = no row, LP-only change =
  row, ranked→unranked row, unranked→ranked row, queues independent); SVG point scaling.
- Integration (throwaway DB + fake Riot):
  - refresh with a changed rank inserts exactly one row for that queue and none for unchanged ones;
  - refresh with no change inserts nothing;
  - failed refresh writes no history;
  - unranked transitions write null tiers;
  - owner-only route: 401 without session, 404 for another player's account, happy path returns
    rows newest first.

## 8. Open questions

1. **Season markers** are out of scope for v1: the timeline is continuous and a seasonal reset
   appears as a drop on the same line. Add season labels only if the chart reads confusingly without
   them.
2. The exact expand/collapse affordance and whether `welcome` shows history during onboarding are
   presentation details for implementation, not data decisions.
