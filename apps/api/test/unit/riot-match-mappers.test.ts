import { describe, expect, test } from 'bun:test'
import { toRiotMatch } from '../../src/riot/mappers.ts'
import type { WireMatch, WireParticipant } from '../../src/riot/wire.ts'

/**
 * Riot's payload → the shape we store (match-history.md §5). The parser already decided what is
 * *acceptable* (B1); this file decides what it *means* — the unit of `gameDuration`, which number
 * is a column and which is arithmetic, and the two values the database's CHECKs must never see.
 *
 * Built from a `WireMatch` literal rather than from a payload on purpose: if this file had to go
 * through `parseMatch` to get an input, a broken parser would look like a broken mapper.
 */

/** Riot's timestamps are epoch **milliseconds**. */
const START_MS = 1795780800000 // 2026-11-27T12:00:00Z
const END_MS = START_MS + 1_800_000

const participant = (slot: number, overrides: Partial<WireParticipant> = {}): WireParticipant => ({
  puuid: `puuid-${slot}`,
  teamId: slot <= 5 ? 100 : 200,
  participantId: slot,
  championId: 100 + slot,
  teamPosition: 'TOP',
  win: slot <= 5,
  kills: slot,
  deaths: 1,
  assists: 2,
  totalMinionsKilled: 100,
  neutralMinionsKilled: 4,
  goldEarned: 10_000,
  visionScore: 20,
  ...overrides,
})

const wire = (overrides: Partial<WireMatch> = {}): WireMatch => ({
  matchId: 'EUW1_7123456789',
  platformId: 'EUW1',
  gameStartTimestamp: START_MS,
  gameEndTimestamp: END_MS,
  gameDuration: 1800,
  queueId: 440,
  mapId: 11,
  gameType: 'MATCHED_GAME',
  gameVersion: '16.21.1.1',
  participants: Array.from({ length: 10 }, (_, index) => participant(index + 1)),
  ...overrides,
})

describe('toRiotMatch — the match', () => {
  test('epoch milliseconds become instants (§5.3)', () => {
    const match = toRiotMatch(wire())
    if (match === null) throw new Error('expected a mapped match')

    expect(match.gameStartAt).toBeInstanceOf(Date)
    expect(match.gameStartAt.toISOString()).toBe('2026-11-27T12:00:00.000Z')
    expect(match.gameEndAt?.toISOString()).toBe('2026-11-27T12:30:00.000Z')
    expect(match.riotMatchId).toBe('EUW1_7123456789')
    expect(match.queueId).toBe(440)
    expect(match.gameVersion).toBe('16.21.1.1')
  })

  test('post-11.20: gameDuration is already seconds and is taken verbatim', () => {
    // dividing here would turn half an hour into 2 seconds; the presence of gameEndTimestamp is
    // what says which unit the field is in (the pinned spec says so explicitly)
    expect(toRiotMatch(wire({ gameDuration: 1800 }))?.durationSeconds).toBe(1800)
  })

  test('pre-11.20: no gameEndTimestamp means the same field is milliseconds', () => {
    const match = toRiotMatch(wire({ gameEndTimestamp: null, gameDuration: 1_800_000 }))

    expect(match?.durationSeconds).toBe(1800)
    expect(match?.gameEndAt).toBeNull()
  })

  test('a remake keeps its real duration — recognising one is a derivation, not a filter', () => {
    const match = toRiotMatch(wire({ gameDuration: 280 }))
    expect(match?.durationSeconds).toBe(280)
  })

  test('an absent label stays absent rather than becoming a guess', () => {
    const match = toRiotMatch(wire({ platformId: null, gameType: null, gameVersion: null }))

    expect(match?.platformId).toBeNull()
    expect(match?.gameType).toBeNull()
    expect(match?.gameVersion).toBeNull()
  })
})

describe('toRiotMatch — the participants', () => {
  test("all ten, with side and slot kept and Riot's cs rule applied", () => {
    const match = toRiotMatch(wire())
    if (match === null) throw new Error('expected a mapped match')

    expect(match.participants).toHaveLength(10)
    expect(match.participants[0]).toEqual({
      puuid: 'puuid-1',
      side: 100,
      slot: 1,
      championId: 101,
      teamPosition: 'TOP',
      win: true,
      kills: 1,
      deaths: 1,
      assists: 2,
      // one column: lane minions plus jungle monsters — the number a player reads as "CS"
      cs: 104,
      goldEarned: 10_000,
      visionScore: 20,
    })
    expect(match.participants[9]?.side).toBe(200)
  })

  test('an empty teamPosition becomes null — "" is not a lane (§7)', () => {
    const match = toRiotMatch(
      wire({
        participants: Array.from({ length: 10 }, (_, index) =>
          participant(index + 1, { teamPosition: '' }),
        ),
      }),
    )

    expect(match?.participants[0]?.teamPosition).toBeNull()
  })

  test('a position we do not recognise is kept verbatim for the renderer to refuse', () => {
    const match = toRiotMatch(
      wire({
        participants: Array.from({ length: 10 }, (_, index) =>
          participant(index + 1, { teamPosition: 'ROAMING' }),
        ),
      }),
    )

    expect(match?.participants[0]?.teamPosition).toBe('ROAMING')
  })
})

describe('toRiotMatch — a side the database would refuse', () => {
  test('a teamId outside 100/200 rejects the match instead of reaching a CHECK', () => {
    const participants = Array.from({ length: 10 }, (_, index) => participant(index + 1))
    // a hypothetical new Riot mode; the insert would fail on `match_participant_side_check`
    participants[9] = participant(10, { teamId: 300 })

    expect(toRiotMatch(wire({ participants }))).toBeNull()
  })
})
