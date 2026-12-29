import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { TeamEventKind } from '@lol/shared'
import { eq } from 'drizzle-orm'
import { memberships, session } from '../../src/db/schema.ts'
import {
  addMembership,
  createSessionCookie,
  createTestApp,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
  type TestServer,
} from './helpers.ts'

/**
 * `GET /api/teams/:slug/events` — the SSE stream (realtime.md §12).
 *
 * What these prove: the guard matches its siblings (401/404), one publish becomes one well-formed
 * frame, events never cross teams, and a revoked session or disabled membership ends the stream on
 * the next keepalive instead of leaving a live feed behind.
 */

const KEEPALIVE_MS = 40

let ctx: TestContext
let server: TestServer
let teamId: string
let otherTeamId: string
let memberId: string
let otherMemberId: string
let memberCookie: string
let otherMemberCookie: string

const base = () => `http://127.0.0.1:${server.port}`

const connect = (cookie: string | undefined, slug: string) => {
  const controller = new AbortController()
  const headers = new Headers()
  if (cookie) headers.set('cookie', cookie)
  const response = fetch(`${base()}/api/teams/${slug}/events`, {
    headers,
    signal: controller.signal,
  })
  return { controller, response }
}

/** The part of a body reader these helpers need, so both fetch and Bun's reader fit. */
type StreamReader = {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<void>
}

const readerOf = (res: Response): StreamReader => res.body!.getReader()

/** Reads one chunk (or the next frame) with a deadline, so a missing frame fails fast. */
async function readChunk(reader: StreamReader, timeoutMs = 1_000): Promise<string> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('timed out waiting for a stream chunk')), timeoutMs),
  )
  const result = await Promise.race([reader.read(), timeout])
  if (result.done || !result.value) throw new Error('stream ended before a chunk arrived')
  return new TextDecoder().decode(result.value)
}

/** Waits for the stream to close, ignoring keepalive comments along the way. */
async function readUntilDone(reader: StreamReader, timeoutMs = 1_500): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const remaining = Math.max(1, deadline - Date.now())
    const timeout = new Promise<{ done: true }>((resolve) =>
      setTimeout(() => resolve({ done: true }), remaining),
    )
    const result = await Promise.race([reader.read(), timeout])
    if (result.done === true) return true
  }
  return false
}

beforeAll(async () => {
  ctx = await createTestContext()
  server = createTestApp(ctx, { eventKeepaliveMs: KEEPALIVE_MS })

  memberId = await createUser(ctx, { name: 'Member' })
  otherMemberId = await createUser(ctx, { name: 'Other' })

  teamId = await seedTeam(ctx, { createdBy: memberId, slug: 'alpha', name: 'Alpha' })
  otherTeamId = await seedTeam(ctx, { createdBy: otherMemberId, slug: 'beta', name: 'Beta' })
  await addMembership(ctx, { teamId, userId: memberId })
  await addMembership(ctx, { teamId: otherTeamId, userId: otherMemberId })

  memberCookie = await createSessionCookie(ctx, memberId)
  otherMemberCookie = await createSessionCookie(ctx, otherMemberId)
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('guards', () => {
  test('without a session the stream is 401', async () => {
    const { response, controller } = connect(undefined, 'alpha')
    const res = await response
    expect(res.status).toBe(401)
    controller.abort()
  })

  test('a member of another team gets 404, like every team route', async () => {
    const { response, controller } = connect(otherMemberCookie, 'alpha')
    const res = await response
    expect(res.status).toBe(404)
    controller.abort()
  })
})

describe('frames', () => {
  test('a published event arrives as one change frame', async () => {
    const { response, controller } = connect(memberCookie, 'alpha')
    const res = await response
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(res.headers.get('cache-control')).toBe('no-cache')
    expect(res.headers.get('x-accel-buffering')).toBe('no')

    const reader = readerOf(res)
    server.bus.publish({ teamId, kind: 'pools' })
    expect(await readChunk(reader)).toBe('event: change\ndata: {"kind":"pools"}\n\n')

    await reader.cancel()
    controller.abort()
  })

  test('every kind is forwarded', async () => {
    const { response, controller } = connect(memberCookie, 'alpha')
    const res = await response
    const reader = readerOf(res)

    const kinds: TeamEventKind[] = ['pools', 'matchdays', 'match:games']
    for (const kind of kinds) server.bus.publish({ teamId, kind })
    const body = await readChunk(reader, 500)
    // frames may arrive coalesced in one chunk, so assert every kind made it
    for (const kind of kinds) expect(body).toContain(`"kind":"${kind}"`)

    await reader.cancel()
    controller.abort()
  })

  test('events for another team never reach this stream', async () => {
    const { response, controller } = connect(memberCookie, 'alpha')
    const res = await response
    const reader = readerOf(res)

    // if the other team's event leaked, it would arrive before this one
    server.bus.publish({ teamId: otherTeamId, kind: 'pools' })
    server.bus.publish({ teamId, kind: 'matchdays' })

    expect(await readChunk(reader)).toBe('event: change\ndata: {"kind":"matchdays"}\n\n')

    await reader.cancel()
    controller.abort()
  })
})

describe('revalidation', () => {
  test('a revoked session closes the stream on the next keepalive', async () => {
    // a dedicated user/session so the shared cookie stays valid for the other tests
    const revokedId = await createUser(ctx, { name: 'Revoked' })
    await addMembership(ctx, { teamId, userId: revokedId })
    const revokedCookie = await createSessionCookie(ctx, revokedId)

    const { response, controller } = connect(revokedCookie, 'alpha')
    const res = await response
    expect(res.status).toBe(200)
    const reader = readerOf(res)

    server.bus.publish({ teamId, kind: 'pools' })
    await readChunk(reader)

    await ctx.db.delete(session).where(eq(session.userId, revokedId))

    expect(await readUntilDone(reader)).toBe(true)
    controller.abort()
  })

  test('a disabled membership closes the stream on the next keepalive', async () => {
    const kickedId = await createUser(ctx, { name: 'Kicked' })
    await addMembership(ctx, { teamId, userId: kickedId })
    const kickedCookie = await createSessionCookie(ctx, kickedId)

    const { response, controller } = connect(kickedCookie, 'alpha')
    const res = await response
    expect(res.status).toBe(200)
    const reader = readerOf(res)

    server.bus.publish({ teamId, kind: 'pools' })
    await readChunk(reader)

    await ctx.db
      .update(memberships)
      .set({ status: 'disabled' })
      .where(eq(memberships.userId, kickedId))

    expect(await readUntilDone(reader)).toBe(true)
    controller.abort()
  })
})
