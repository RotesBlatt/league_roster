import { describe, expect, test } from 'bun:test'
import { parseMatch } from '../../src/riot/wire.ts'

/**
 * The trust boundary for one match-v5 detail payload (riot-api.md §2.1, match-history.md §5.1).
 *
 * Two rules, and the difference between them is the whole test file:
 *
 * - a field we **store** and cannot read → the match is rejected, so a half-row never reaches the
 *   database. That is what `null` means here;
 * - a field we **do not store** may be missing, wrong or invented without costing us the game.
 *
 * Unknown fields pass on purpose: Riot ships new ones (`challenges`, `missions`, `perks`) every few
 * patches, and rejecting a payload for carrying more than we asked for would break on day one.
 */

const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']

/** Riot's timestamps are epoch **milliseconds** — unlike `startTime`, which is seconds (§4.3). */
const START_MS = 1795780800000 // 2026-11-27T12:00:00Z

/** One participant with everything we store, plus noise a real payload carries. */
const participant = (slot: number, overrides: Record<string, unknown> = {}) => ({
  puuid: `puuid-${slot}`,
  teamId: slot <= 5 ? 100 : 200,
  participantId: slot,
  championId: 100 + slot,
  teamPosition: POSITIONS[(slot - 1) % 5],
  win: slot <= 5,
  kills: slot,
  deaths: 1,
  assists: 2,
  totalMinionsKilled: 100 + slot,
  neutralMinionsKilled: 4,
  goldEarned: 10_000 + slot,
  visionScore: 20 + slot,
  // noise: never copied by us, must not break the parse
  perks: { styles: [] },
  challenges: { kda: 2 },
  allInPings: 3,
  champLevel: 18,
  ...overrides,
})

const payload = (
  info: Record<string, unknown> = {},
  metadata: Record<string, unknown> = {},
): unknown => ({
  metadata: { dataVersion: '2', matchId: 'EUW1_7123456789', participants: [], ...metadata },
  info: {
    gameCreation: START_MS,
    gameStartTimestamp: START_MS,
    gameEndTimestamp: START_MS + 1_800_000,
    gameDuration: 1800,
    gameId: 7123456789,
    gameMode: 'CLASSIC',
    gameName: 'teambuilder-match-7123456789',
    gameType: 'MATCHED_GAME',
    gameVersion: '16.21.1.1',
    mapId: 11,
    platformId: 'EUW1',
    queueId: 440,
    teams: [],
    participants: Array.from({ length: 10 }, (_, index) => participant(index + 1)),
    ...info,
  },
})

describe('parseMatch — the fields we store', () => {
  test('one match, ten participants, the ids and the stats verbatim', () => {
    const match = parseMatch(payload())
    if (match === null) throw new Error('expected a parsed match')

    expect(match.matchId).toBe('EUW1_7123456789')
    expect(match.platformId).toBe('EUW1')
    expect(match.gameStartTimestamp).toBe(START_MS)
    expect(match.gameEndTimestamp).toBe(START_MS + 1_800_000)
    expect(match.gameDuration).toBe(1800)
    expect(match.queueId).toBe(440)
    expect(match.gameType).toBe('MATCHED_GAME')
    expect(match.gameVersion).toBe('16.21.1.1')

    expect(match.participants).toHaveLength(10)
    expect(match.participants[0]).toEqual({
      puuid: 'puuid-1',
      teamId: 100,
      participantId: 1,
      championId: 101,
      teamPosition: 'TOP',
      win: true,
      kills: 1,
      deaths: 1,
      assists: 2,
      totalMinionsKilled: 101,
      neutralMinionsKilled: 4,
      goldEarned: 10_001,
      visionScore: 21,
    })
    // the other side exists too, and it lost — all ten are stored, not just ours (§5.1)
    expect(match.participants[9]?.teamId).toBe(200)
    expect(match.participants[9]?.win).toBe(false)
  })

  test('noise is dropped, not carried into our shape', () => {
    const match = parseMatch(payload())
    const first = match?.participants[0]

    expect(first).not.toBeUndefined()
    expect(Object.keys(first!).sort()).toEqual([
      'assists',
      'championId',
      'deaths',
      'goldEarned',
      'kills',
      'neutralMinionsKilled',
      'participantId',
      'puuid',
      'teamId',
      'teamPosition',
      'totalMinionsKilled',
      'visionScore',
      'win',
    ])
  })

  test("an empty teamPosition stays empty — nulling it is the mapper's job (§7)", () => {
    const match = parseMatch(
      payload({
        participants: Array.from({ length: 10 }, (_, index) =>
          participant(index + 1, { teamPosition: '' }),
        ),
      }),
    )

    expect(match?.participants[0]?.teamPosition).toBe('')
  })
})

describe('parseMatch — what may be missing', () => {
  test('a pre-11.20 payload has no gameEndTimestamp, and that is not a rejection', () => {
    const { info, metadata } = payload() as { info: Record<string, unknown>; metadata: unknown }
    delete info.gameEndTimestamp

    const match = parseMatch({ info, metadata })
    expect(match?.gameEndTimestamp).toBeNull()
  })

  test('gameType, gameVersion and platformId are labels we can live without', () => {
    const { info, metadata } = payload() as { info: Record<string, unknown>; metadata: unknown }
    delete info.gameType
    delete info.gameVersion
    delete info.platformId

    const match = parseMatch({ info, metadata })
    expect(match).not.toBeNull()
    expect(match?.gameType).toBeNull()
    expect(match?.gameVersion).toBeNull()
    expect(match?.platformId).toBeNull()
  })
})

describe('parseMatch — a body we cannot store is null', () => {
  test.each([
    ['not an object', []],
    ['no metadata', { info: (payload() as { info: unknown }).info }],
    ['a blank matchId', payload({}, { matchId: '' })],
    ['no info', { metadata: { matchId: 'EUW1_1' } }],
    ['no participants', payload({ participants: [] })],
    ['participants that are not a list', payload({ participants: {} })],
    ['no gameStartTimestamp', payload({ gameStartTimestamp: undefined })],
    ['a string queueId', payload({ queueId: '440' })],
    ['no gameDuration', payload({ gameDuration: undefined })],
  ])('%s', (_name, body) => {
    expect(parseMatch(body)).toBeNull()
  })

  test('one unreadable participant costs the whole match, not one row', () => {
    const participants = Array.from({ length: 10 }, (_, index) => participant(index + 1))
    // a stored stat vanished — storing the other nine would be a game with a hole in it
    participants[3] = { ...participants[3]!, goldEarned: undefined as unknown as number }

    expect(parseMatch(payload({ participants }))).toBeNull()
  })

  test('a participant without a puuid is refused — that row could never say who played', () => {
    const participants = Array.from({ length: 10 }, (_, index) => participant(index + 1))
    participants[0] = { ...participants[0]!, puuid: '' }

    expect(parseMatch(payload({ participants }))).toBeNull()
  })
})
