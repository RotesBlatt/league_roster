import { describe, expect, test } from 'bun:test'
import { isSummonersRift, SUMMONERS_RIFT_MAP_ID } from '../src/match.ts'

/**
 * "Is this a game we store at all?" (match-history.md §6)
 *
 * The product decision is **Summoner's Rift only**. Arena, ARAM and everything else are not our
 * concern, and that is not a filter on a list — it decides whether a detail call becomes a row.
 *
 * The discriminator is **`mapId`, not `queueId`**, and the data says why. Measured over one account's
 * last 20 games (2026-11-29):
 *
 * | queueId | mapId | mode | participants |
 * | --- | --- | --- | --- |
 * | 400 / 440 / 710 / **3130** | 11 | CLASSIC | 10 |
 * | 1750 | 30 | CHERRY (Arena) | 18 |
 *
 * Two things follow. A `queueId` allowlist would have **dropped queue 3130**, a real Summoner's Rift
 * queue that appears in no list we maintain. And a custom game is `queueId: 0` whether it was played
 * on the Rift or on the Howling Abyss, so the queue cannot answer the question the map can.
 */
describe('isSummonersRift', () => {
  test('map 11 is the Rift — every queue that carries it is ours', () => {
    expect(SUMMONERS_RIFT_MAP_ID).toBe(11)
    expect(isSummonersRift(11)).toBe(true)
  })

  test('the other maps are not, whatever queue they claim', () => {
    // Howling Abyss (ARAM) 12, Twisted Treeline 10, Nexus Blitz 21, Arena/Cherry 30
    for (const mapId of [12, 10, 21, 30]) expect(isSummonersRift(mapId)).toBe(false)
  })

  test('an unknown map is refused, not guessed into the store', () => {
    // a new map is a *decision*, the same way a new queue is `other` and not a label to assume
    for (const mapId of [0, -1, 99, 0.5, Number.NaN]) expect(isSummonersRift(mapId)).toBe(false)
  })
})
