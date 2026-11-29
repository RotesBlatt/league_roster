import { describe, expect, test } from 'bun:test'
import { isIntegrityViolation, uniqueViolation } from '../../src/lib/pg-errors.ts'

/**
 * The one behaviour that matters: a unique violation must be recognisable **through** drizzle's
 * error wrapping, or a duplicate Riot ID becomes a 500.
 */
describe('uniqueViolation', () => {
  test('reads the name from the key postgres.js actually sets', () => {
    // NOT `constraint`: that is the node-postgres spelling and is absent in our driver.
    expect(uniqueViolation({ code: '23505', constraint_name: 'riot_account_one_main_idx' })).toBe(
      'riot_account_one_main_idx',
    )
  })

  test('finds them when drizzle put the driver error on cause', () => {
    const wrapped = new Error('Failed query: insert into riot_account ...', {
      cause: { code: '23505', constraint_name: 'riot_account_userId_riot_id_idx' },
    })

    expect(uniqueViolation(wrapped)).toBe('riot_account_userId_riot_id_idx')
  })

  test('still accepts the node-postgres spelling, so the helper is not driver-locked', () => {
    expect(uniqueViolation({ code: '23505', constraint: 'some_idx' })).toBe('some_idx')
  })

  test('is not fooled by other database errors', () => {
    expect(uniqueViolation({ code: '23502' })).toBeNull()
    expect(uniqueViolation(new Error('socket closed'))).toBeNull()
    expect(uniqueViolation(null)).toBeNull()
    expect(uniqueViolation('boom')).toBeNull()
  })

  test('a unique violation without a named constraint is still recognised', () => {
    expect(uniqueViolation({ code: '23505' })).toBe('')
  })

  test('does not walk a cause cycle forever', () => {
    const a: { code?: string; cause?: unknown } = { cause: undefined }
    const b = { cause: a }
    a.cause = b

    expect(uniqueViolation(a)).toBeNull()
  })
})

/**
 * "Is this our fault, or the payload's?" (match-history.md §6, B4)
 *
 * A game Riot sends that our schema cannot hold is a **data** problem: it should be skipped and
 * recorded, and the walk must carry on. A dropped connection is a different thing entirely —
 * skipping every game because the database blinked would quietly lose a year of history.
 *
 * SQLSTATE class 23 is "integrity constraint violation" (23 505 unique, 23 514 check, 23 502 not
 * null, 23 503 foreign key), which is exactly the bucket "the row does not fit the schema".
 */
describe('isIntegrityViolation', () => {
  test('the constraint families we actually hit are recognised', () => {
    for (const code of ['23514', '23505', '23502', '23503']) {
      expect(isIntegrityViolation({ code })).toBe(true)
    }
  })

  test('it reads through drizzle wrapping, like every other pg error here', () => {
    const wrapped = new Error('Failed query: insert into match_participant ...', {
      cause: { code: '23514', constraint_name: 'match_participant_slot_check' },
    })

    expect(isIntegrityViolation(wrapped)).toBe(true)
  })

  test('a connection or timeout error is NOT swallowed — it must still stop the walk', () => {
    // 08006 connection_failure, 57014 query_canceled, and a plain socket error
    for (const error of [{ code: '08006' }, { code: '57014' }, new Error('socket closed')]) {
      expect(isIntegrityViolation(error)).toBe(false)
    }
  })

  test('is not fooled by junk', () => {
    for (const error of [null, undefined, 'boom', 42, { code: 23514 }]) {
      expect(isIntegrityViolation(error)).toBe(false)
    }
  })
})
