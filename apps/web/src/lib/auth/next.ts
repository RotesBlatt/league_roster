/**
 * Where to send someone after signing in or up. Only a single-slash app-relative path is
 * accepted, so a hand-crafted `?next=` cannot become an open redirect (`//host` and `/\host`
 * are treated by browsers as protocol-relative). Everything else falls back to the root.
 */
export function safeNext(value: string | null | undefined): string {
  if (!value) return '/'
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/'
  return value
}
