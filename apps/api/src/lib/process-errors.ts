import { logUnhandled } from './log/lifecycle.ts'
import type { Logger } from './log/logger.ts'

type ErrorEvent = 'uncaughtException' | 'unhandledRejection'

export interface ProcessLike {
  on(event: 'uncaughtException', listener: (error: unknown) => void): unknown
  on(event: 'unhandledRejection', listener: (reason: unknown) => void): unknown
}

/**
 * The process error policy. Production exits on an unhandled error so a supervisor restarts a
 * clean process. Development keeps running: `bun --hot` turns a broken module import into an
 * unhandled rejection, and exiting there would kill the API until someone restarted it by hand —
 * while Vite keeps serving a page whose backend is silently gone. Logging and staying alive lets
 * the watcher reload the fixed module.
 */
export function installProcessErrorHandlers({
  logger,
  isProduction,
  close,
  target = process,
  exit = (code: number) => process.exit(code),
}: {
  logger: Logger
  isProduction: boolean
  close: () => Promise<unknown>
  target?: ProcessLike
  exit?: (code: number) => void
}): void {
  const handle = (kind: ErrorEvent, error: unknown) => {
    logUnhandled(logger, kind, error)
    if (!isProduction) return
    void close().finally(() => exit(1))
  }

  target.on('uncaughtException', (error) => handle('uncaughtException', error))
  target.on('unhandledRejection', (reason) => handle('unhandledRejection', reason))
}
