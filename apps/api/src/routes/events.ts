import { Elysia } from 'elysia'
import type { Auth } from '../auth.ts'
import type { Db } from '../db/index.ts'
import { getMembership } from '../lib/teams.ts'
import type { AuthPlugin } from '../plugins/auth.ts'
import type { Bus } from '../realtime/bus.ts'

/**
 * `GET /api/teams/:slug/events` — one SSE stream per open tab (realtime.md §12).
 *
 * A frame is a **hint**: `event: change` + `{"kind":"…"}`, never rows. The client refetches from the
 * API, so a dropped event costs freshness, not state.
 *
 * The connection is authorized once by the `teamMember` guard, then the 30 s keepalive comment
 * doubles as the auth tick: it re-reads the session and membership and closes the stream when
 * either is gone, so a revoked session or a kicked member does not keep a live feed.
 */

export const EVENT_KEEPALIVE_MS = 30_000

type Deps = {
  db: Db
  auth: Auth
  bus: Bus
  /** tests shrink the keepalive so revocation does not take 30 s to prove */
  keepaliveMs?: number
}

const HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache',
  connection: 'keep-alive',
  'x-accel-buffering': 'no',
}

const frame = (kind: string) => `event: change\ndata: ${JSON.stringify({ kind })}\n\n`

export function createEventRoutes(deps: Deps, authPlugin: AuthPlugin) {
  const keepaliveMs = deps.keepaliveMs ?? EVENT_KEEPALIVE_MS

  return new Elysia().use(authPlugin).get(
    '/events',
    async ({ team, user, request }) => {
      const encoder = new TextEncoder()
      let cancelStream = () => {}

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false
          let unsubscribe = () => {}
          let timer: ReturnType<typeof setInterval> | undefined
          let revalidating = false

          const onAbort = () => close()

          const release = () => {
            if (timer) clearInterval(timer)
            unsubscribe()
            request.signal.removeEventListener('abort', onAbort)
          }

          const close = () => {
            if (closed) return
            closed = true
            release()
            try {
              controller.close()
            } catch {
              // the consumer may already have cancelled the stream
            }
          }

          unsubscribe = deps.bus.subscribe({ teamId: team.id }, (event) => {
            if (closed) return
            try {
              controller.enqueue(encoder.encode(frame(event.kind)))
            } catch {
              close()
            }
          })

          const stillMember = async (): Promise<boolean> => {
            const active = await deps.auth.api.getSession({ headers: request.headers })
            if (!active || active.user.id !== user.id) return false
            const membership = await getMembership(deps.db, {
              teamId: team.id,
              userId: user.id,
            })
            return membership?.status === 'active'
          }

          timer = setInterval(() => {
            if (closed || revalidating) return
            revalidating = true
            void (async () => {
              try {
                if (!(await stillMember())) {
                  close()
                  return
                }
                if (!closed) controller.enqueue(encoder.encode(': ping\n\n'))
              } catch {
                // a transient auth/db failure keeps the stream alive; the next tick rechecks
              } finally {
                revalidating = false
              }
            })()
          }, keepaliveMs)

          request.signal.addEventListener('abort', onAbort, { once: true })

          cancelStream = () => {
            if (closed) return
            closed = true
            release()
          }
        },
        cancel() {
          cancelStream()
        },
      })

      return new Response(stream, { headers: HEADERS })
    },
    { teamMember: true },
  )
}

export type EventRoutes = ReturnType<typeof createEventRoutes>
