/**
 * The inline note editor's three decisions (match-history.md §9), kept out of the component.
 *
 * The component owns state and the request; these own the strings. `noteWrite` trims the same way
 * the API does, so the value the input showed is the value that comes back on the next fetch —
 * otherwise the cell would visibly change a second after saving.
 */
export function noteDraft(note: string | null): string {
  return note ?? ''
}

export function noteWrite(draft: string): string {
  return draft.trim()
}

export function noteEdited(original: string | null, draft: string): boolean {
  return noteWrite(noteDraft(original)) !== noteWrite(draft)
}
