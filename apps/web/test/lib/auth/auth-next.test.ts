import { describe, expect, test } from 'bun:test'
import { safeNext } from '../../../src/lib/auth/next.ts'

describe('safeNext', () => {
  test('keeps an app-relative path', () => {
    expect(safeNext('/join/abc123')).toBe('/join/abc123')
    expect(safeNext('/')).toBe('/')
  })

  test('falls back to the root for absolute or protocol-relative values', () => {
    expect(safeNext('https://evil.example')).toBe('/')
    expect(safeNext('//evil.example')).toBe('/')
    expect(safeNext('/\\evil.example')).toBe('/')
    expect(safeNext('join/abc')).toBe('/')
  })

  test('falls back to the root when the parameter is missing', () => {
    expect(safeNext(null)).toBe('/')
    expect(safeNext(undefined)).toBe('/')
    expect(safeNext('')).toBe('/')
  })
})
