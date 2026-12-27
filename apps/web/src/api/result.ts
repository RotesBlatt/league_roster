/**
 * Pure helpers around Eden results. No window/document access, so they are unit-testable
 * without a DOM harness.
 */

export class ApiError extends Error {
  status: number
  /** the API's machine-readable code when the error body carries one */
  code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export type EdenResult<T> = { data: T | null; error: unknown; status: number }

function errorValue(error: unknown): unknown {
  if (error && typeof error === 'object' && 'value' in error) {
    return (error as { value: unknown }).value
  }
  return error
}

export function messageOf(error: unknown): string {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const value = errorValue(error)
    if (value && typeof value === 'object' && 'message' in value) {
      const message = (value as { message?: unknown }).message
      if (typeof message === 'string' && message.length > 0) return message
    }
  }
  return 'Request failed'
}

export function codeOf(error: unknown): string | undefined {
  const value = errorValue(error)
  if (value && typeof value === 'object' && 'code' in value) {
    const code = (value as { code?: unknown }).code
    if (typeof code === 'string' && code.length > 0) return code
  }
  return undefined
}

/** Eden resolves errors instead of throwing — this turns them into exceptions for React Query. */
export async function unwrap<T>(request: PromiseLike<EdenResult<T>>): Promise<T> {
  const result = await request
  if (result.error) {
    throw new ApiError(result.status, messageOf(result.error), codeOf(result.error))
  }
  return result.data as T
}
