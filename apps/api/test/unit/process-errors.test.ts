import { describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { createLogger } from '../../src/lib/log/logger.ts'
import { installProcessErrorHandlers } from '../../src/lib/process-errors.ts'

function capture() {
  const lines: string[] = []
  const logger = createLogger({
    level: 'debug',
    destination: { write: (chunk) => lines.push(chunk) },
  })
  return {
    logger,
    records() {
      return lines
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    },
  }
}

function setup(isProduction: boolean) {
  const s = capture()
  const target = new EventEmitter()
  let closed = 0
  const exits: number[] = []
  installProcessErrorHandlers({
    logger: s.logger,
    isProduction,
    close: async () => {
      closed += 1
    },
    target,
    exit: (code) => exits.push(code),
  })
  return { s, target, exits, closed: () => closed }
}

describe('process error handlers', () => {
  test('development logs an unhandled rejection and keeps the API alive', () => {
    const { s, target, exits, closed } = setup(false)

    target.emit('unhandledRejection', new SyntaxError("Export named 'x' not found"))

    expect(s.records()[0]).toMatchObject({
      event: 'process.unhandled_error',
      level: 'error',
      kind: 'unhandledRejection',
    })
    expect(closed()).toBe(0)
    expect(exits).toEqual([])
  })

  test('development keeps a module error from killing the server through uncaughtException too', () => {
    const { s, target, exits, closed } = setup(false)

    target.emit('uncaughtException', new Error('boom'))

    expect(s.records()[0]).toMatchObject({
      event: 'process.unhandled_error',
      kind: 'uncaughtException',
    })
    expect(closed()).toBe(0)
    expect(exits).toEqual([])
  })

  test('production closes resources and exits 1 after logging', async () => {
    const { s, target, exits, closed } = setup(true)

    target.emit('unhandledRejection', new Error('boom'))
    await Bun.sleep(0)

    expect(s.records()[0]).toMatchObject({ event: 'process.unhandled_error' })
    expect(closed()).toBe(1)
    expect(exits).toEqual([1])
  })
})
