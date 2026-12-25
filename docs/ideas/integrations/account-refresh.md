# Idea — account snapshots stay fresh

**Status:** idea, nothing implemented.
**Triage:** ready-for-human
**Depends on:** `riot-api.md` (the injected Riot client, the `riot_account` snapshot columns and
`lookupAccount`), `match-history.md` §4 (the hourly sync loop, `account_sync`, the shared Riot token
bucket and the advisory lock).
**Not the same thing as:** rank history — that is its own idea (`frontend/rank-history.md`), which
depends on this one storing LP and refreshing on a cadence. This doc only keeps the *current*
snapshot true.

## 1. The problem

The snapshot (`summonerLevel`, `profileIconId`, solo/flex tier + division) is written **only when an
account is saved** (`POST /api/me/riot-accounts`). `riot-api.md` §11.3 explicitly deferred scheduled
refresh, so an account's rank is as old as the day it was added. A player who climbs a division still
shows the old badge; a daily-expiring dev key does not change that, it only makes the stale snapshot
unavoidable in normal use.

The same idea adds **Ranked 5v5** as a third supported queue: its rank is stored, refreshed and
shown next to solo and flex.

## 2. What triggers a refresh

Two triggers, both evaluated inside the existing hourly match-sync tick (§4 below):

| Trigger | When | What it catches |
| --- | --- | --- |
| **New game** | The sync pass stored a new Riot game for the account whose `queueId` is `420` (solo), `440` (flex) or `710` (Ranked 5v5) | rank/LP changes from playing |
| **Daily fallback** | `fetchedAt` is `null` or older than 24 hours, regardless of new games | Master+ decay, seasonal soft reset, level/icon drift |

- **Only queues that can change a stored rank trigger the immediate refresh.** A stored normal,
  ARAM or custom game does not spend the extra calls.
- **The daily fallback also refreshes a renamed Riot ID.** It calls `accounts/by-puuid/{puuid}`
  (already in the generated types, not yet in `RiotClient`) and updates `gameName`/`tagLine` when
  Riot's current label differs. The new-game trigger does not need the third call.
- **Live accounts only.** `archivedAt IS NOT NULL` accounts are skipped by both triggers.
- **No backfill.** History starts from the first refresh after the feature ships; Riot offers no
  past ranks to reconstruct.

## 3. What a refresh fetches and writes

By `puuid`, on the account's stored platform (`platformRegion` derives the regional host when
needed):

```text
summoner-v4  by-puuid   → summonerLevel, profileIconId
league-v4    by-puuid   → one entry per ranked queue:
                           solo     (RANKED_SOLO_5x5)
                           flex     (RANKED_FLEX_SR)
                           ranked5  (queueType to confirm live, see §8)
daily fallback only:
account-v1   by-puuid   → current gameName, tagLine
```

- **2 calls per refresh** (3 on the daily fallback). At team scale this is negligible against the
  shared bucket; a refresh still takes budget through the same `TokenBucket` as every other Riot
  call.
- **All-or-nothing write.** A refresh updates the snapshot only when every call for that refresh
  succeeded (both summoner and league, plus the account call on the daily path). Any failure — 429,
  expired key, timeout, outage, partial answer — leaves the **entire previous snapshot untouched**
  and is retried on a later tick. Riot being down never blanks a rank or level.
- **Empty league answer is success.** Riot answering `[]` (or with no entry for a queue) means
  "unranked"; that clears the stored rank for that queue rather than counting as a failure.
- **Snapshot columns grow LP and a third queue:**

  ```text
  riot_account
    summonerLevel, profileIconId, fetchedAt        (existing)
    soloTier,    soloDivision,    soloLP
    flexTier,    flexDivision,    flexLP
    ranked5Tier, ranked5Division, ranked5LP
  ```

  `LP` is the integer `leaguePoints` Riot sends (`0..100` below Master; continuous above).
  `fetchedAt` remains "when the snapshot was last successfully written" and doubles as the daily
  due timestamp.
- **Failures are logged, not stored as unreadable.** A failed refresh is a `riot_account.refresh`
  log line with the Riot error kind; it must not set the unreadable badge that `account_sync`
  drives for a puuid Riot will not list.
- **Ranked 5v5 vocabulary.** Once confirmed (§8), `queueType` joins `QUEUES` in
  `packages/shared/src/riot.ts`, `toRanks` returns three ranks, and the DTO/schema/UI label maps
  carry it alongside solo and flex. The fixture recorded from the live payload becomes the mapper
  test.

## 4. Where it runs

Inside `runMatchSyncTick` (`apps/api/src/lib/match-sync-tick.ts`), under the existing advisory lock
and the existing per-account walk:

1. `syncAccount` runs for a due account.
2. It reports whether the walk **created** any new game and, if so, the created queues.
3. The tick refreshes the snapshot immediately when a created game was `420`, `440` or `710`.
4. Separately, accounts whose `fetchedAt` is older than 24 hours (or null) are refreshed in the
   same tick.

No second timer, no second lock, no second bucket: the refresh is a small addition to the one loop
that already owns Riot polling. The pure rules — "is a refresh due", "did a created queue trigger
one", and the all-or-nothing decision — live in plain functions, unit-tested without infrastructure;
the tick only wires them to the fake/real `RiotClient`.

## 5. UI

- **Ranked 5v5 is shown everywhere ranks are shown today:** the profile account row and the roster
  rank badges (`RankTags`), with the queue labels in `lib/profile/rank.ts`.
- **LP text appears on the collapsed account row only for Master+ accounts** (tier `MASTER`,
  `GRANDMASTER` or `CHALLENGER`), next to the rank emblem. Below Master the row stays emblem-only;
  LP there moves every game and resets on promotion.
- **No freshness timestamp or stale warning.** The refresh runs silently; the account row keeps its
  current shape apart from Ranked 5v5 and Master+ LP. Level and icon refresh in the background
  without new UI.

## 6. Decisions forced by this idea (grilling, 2026-12-25)

1. Refresh schedule: **hourly loop, new ranked game + daily fallback** (not a blind hourly refresh,
   not lazy-on-read, not manual-only).
2. Immediate trigger: **only newly stored solo, flex or Ranked 5v5 games**.
3. Payload: **full snapshot** (level, icon, all three ranks with LP) on both paths; **rename label
   refresh only on the daily fallback**, via `accounts/by-puuid`.
4. Failure handling: **all-or-nothing**; an empty league answer is a successful "unranked".
5. UI freshness: **no timestamp or warning**; LP shown on the collapsed row only for Master+.
6. Ranked 5v5 is **in scope now**, not a later follow-up.
7. History stays a **separate idea** (`frontend/rank-history.md`) — freshness is useful without it.

## 7. Testing

- Unit: due rule (fetchedAt older than 24h/null), created-queue trigger (420/440/710 vs others),
  all-or-nothing refresh result, `toRanks` with three queues and an unconfirmed fourth queueType
  ignored.
- Fixtures: league payloads for solo/flex/ranked5, including unranked (`[]`) and the live Ranked
  5v5 entry; summoner and account-by-puuid payloads.
- Integration (throwaway DB + fake Riot):
  - new solo/flex/ranked5 game → snapshot updated, level/icon and all three ranks written;
  - new normal/ARAM game → no extra snapshot calls;
  - no games, `fetchedAt` older than 24h → refresh runs, rename updates the label;
  - archived account → skipped;
  - Riot 429/timeout/partial → previous snapshot unchanged and retried later;
  - empty league answer → ranks cleared, level/icon still updated.

## 8. Open questions

1. **Ranked 5v5 `queueType` string** and the **queue-710 match mapping** are unconfirmed: 710 is in
   the match queue table from the product owner and is not in Riot's published `queues.json`. Before
   the mapper accepts the value, capture one live `league-v4` entry for an account with a Ranked 5v5
   rank and one match payload with `queueId: 710`; the exact `queueType` string goes into the shared
   vocabulary and the recorded payload becomes the fixture. No guessed string ships in code.
2. Whether Riot returns the Ranked 5v5 entry under `entries/by-puuid` at all (vs a separate
   endpoint) is confirmed by the same live payload; if it is a separate call, the refresh budget
   grows by one call and this doc's §3 is corrected before implementation.
