# Idea — replay import: fill a matchday game from a `.rofl` file

**Status:** idea, nothing implemented. Written down 2026-12-31.
**Depends on:** [`matchdays.md`](matchdays.md) (the `match_game` row this fills), `player-profiles.md`
(`riot_account.puuid` is how an import recognises our side).
**Not:** replay playback, an archive of `.rofl` files, or a draft extractor. The file is a shortcut for
the hand-entry path, nothing more.

## 1. The idea

Most of a scrim or league game is typed into the matchday by hand today (§2.1 of `matchdays.md`):
result, side, and whatever else the team wants to record. But the League client already writes a
`.rofl` replay file for every game it observes, and that file carries a small JSON metadata block with
the end-of-game scoreboard — including the winning side. Dropping the replay on a game row should fill
the row instead of a person clicking `W`/`L` and `Blue`/`Red`.

The file also holds far more than the record wants: the rest of the container is the encrypted game
payload (timeline, events, every packet) and is tens of megabytes. We neither upload it nor store it.

## 2. What a `.rofl` actually contains

Community-documented format ([`lolrofl-rs`](https://github.com/Ayowel/lolrofl-rs/blob/master/ROFLFormat.adoc),
[`ReplayBook`](https://github.com/fraxiinus/ReplayBook), [`lolrofl-rs` docs](https://docs.rs/lolrofl/latest/lolrofl/struct.Rofl.html)):

- A 288-byte binary header with the file magic (`RIOT`), total length, and the offset/length of the
  JSON metadata and of the payload header.
- The **JSON metadata block**: readable UTF-8, typically a few tens of KB. It carries game length,
  the patch version, and a per-player list with Riot ID, **puuid**, champion, team (100 = blue,
  200 = red), position, win flag, and end-of-game stats (KDA, CS, gold, damage, vision, items …).
- A payload header (game id, duration, chunk/keyframe counts, encryption key) and the encrypted
  payload — the part that is large.

Version quirks to verify before building (§6): legacy ROFL (`RIOT\0\0`) keeps metadata after the file
header; modern ROFL2 (`RIOT\x02\x00`) moved metadata to the **end** of the file from patch 14.11, and
the 14.9–14.10 replays have **no metadata at all**. Metadata also does not contain picks/bans in
order (so it cannot feed the drafter), and ROFL2 has no Riot match id (so it cannot link a
`match-history` row).

## 3. Decisions

- **Only the metadata block crosses the wire.** The browser reads the header/slice needed to locate
  the metadata JSON and uploads just that block to the API; the API parses and validates it. Full
  replays stay on the uploader's machine and are never stored. The server never trusts
  client-computed `result`/`side`.
- **The import fills `result` and `side` only.** Those are the two fields `match_game` records today.
  Champions, KDA and the rest of the scoreboard are not stored; whether the metadata should later
  feed champion columns or the drafter is an open question (§6). No raw JSON blob is kept.
- **Our side is found by puuid.** Compare the replay's participant puuids against the team's
  `riot_account` rows. The side with the most known members is ours; `result` comes from that side's
  win flag. If no puuid matches, or the split is ambiguous, show both five-player lists and let the
  user pick our side.
- **Per-row drop, batch fills rows.** Each quick game row on the matchday page accepts a dropped
  `.rofl` and fills that row. Dropping several files at once fills successive empty rows in file
  order, appending new game rows up to `bestOf` when needed; when no empty row remains, filled rows
  are not appended past `bestOf`.
- **Overwrite, no fingerprint.** A replay may fill a row that already has a result or side; a person
  can still correct it by hand. Filled rows are skipped when a batch looks for empty rows, so
  re-dropping the same files never invents extra games. No hash/game-id column is added.
- **Provenance stays `manual`.** `resultSource` is unchanged; `recordedBy` and `recordedAt` are set
  to the member who imported the file. The replay is a faster keyboard, not a new source of truth,
  so the result remains editable like any hand-entered one.

## 4. Flow

```text
matchday page, quick game row 2
  drop game2.rofl  →  browser slices metadata  →  POST metadata block
                   →  API validates header/shape, parses participants
                   →  puuid match finds our side (or user picks)
                   →  PATCH game row: result, side, recordedBy, recordedAt

drop 3 files on the matchday  →  fill next 3 empty rows in order,
                                 append up to bestOf if fewer exist
```

## 5. Model sketch

No schema change expected: `match_game` already has `result`, `side`, `recordedBy`, `recordedAt`, and
`resultSource` remains `manual`. The parser is a pure function (given metadata bytes → participants
and winner) so it can be unit-tested without files or a browser.

## 6. Open questions

1. **ROFL/ROFL2 metadata offsets across patches.** The header layout differs between legacy ROFL and
   ROFL2, and 14.9–14.10 files have none. Which patches must work, and how should an unreadable file
   fail? Needs a small research pass with real files before implementation.
2. **Champions.** The metadata has both fives' champions; the record does not store them. Should a
   later idea read them (and, separately, can draft order/bans ever be recovered from the payload
   without the encrypted timeline)?
3. **Match-history link.** ROFL2 has no Riot match id, so an import cannot set `riotMatchId`. Is that
   permanently out of scope, or only when a legacy file happens to carry a game id?
4. **Archived matchdays.** Should imports be refused on an archived (frozen) matchday, or does the
   frozen status only apply to the result fields?
5. **File validation errors.** What does the UI show for a wrong file, a replay without metadata, or
   a replay whose puuids match nobody on the series side and the user cancels the manual pick?
