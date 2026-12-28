import { describe, expect, test } from 'bun:test'
import {
  didCreatedGameTriggerRefresh,
  isRefreshDue,
  RANK_QUEUES,
  REFRESH_INTERVAL_MS,
} from '../src/index.ts'

describe('isRefreshDue', () => {
  const now = new Date('2026-12-25T12:00:00Z')

  test('a snapshot that was never fetched is due', () => {
    expect(isRefreshDue(null, now)).toBe(true)
  })

  test('older than 24 hours is due', () => {
    const old = new Date(now.getTime() - REFRESH_INTERVAL_MS - 1)
    expect(isRefreshDue(old, now)).toBe(true)
  })

  test('exactly 24 hours is still fresh', () => {
    const boundary = new Date(now.getTime() - REFRESH_INTERVAL_MS)
    expect(isRefreshDue(boundary, now)).toBe(false)
  })

  test('a recent snapshot is fresh', () => {
    const recent = new Date(now.getTime() - 60_000)
    expect(isRefreshDue(recent, now)).toBe(false)
  })

  test('a timestamp in the future is not due', () => {
    const future = new Date(now.getTime() + 60_000)
    expect(isRefreshDue(future, now)).toBe(false)
  })
})

describe('didCreatedGameTriggerRefresh', () => {
  test('solo, flex and Ranked 5v5 games trigger a refresh', () => {
    for (const queue of Object.values(RANK_QUEUES)) {
      expect(didCreatedGameTriggerRefresh([queue.queueId])).toBe(true)
    }
  })

  test('other queues do not trigger one', () => {
    for (const queueId of [0, 400, 430, 1740, 1750, 3130]) {
      expect(didCreatedGameTriggerRefresh([queueId])).toBe(false)
    }
  })

  test('one triggering game among other new games is enough', () => {
    expect(didCreatedGameTriggerRefresh([400, RANK_QUEUES.flex.queueId, 1750])).toBe(true)
  })

  test('an empty list does not trigger one', () => {
    expect(didCreatedGameTriggerRefresh([])).toBe(false)
  })
})
