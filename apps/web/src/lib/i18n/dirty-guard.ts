/**
 * The unsaved-work signal for the language switcher (i18n.md §5): editors register their dirty
 * flag under their own owner id, and `hasUnsavedWork()` answers whether any of them holds
 * unsaved work. Both planner grids register here, so their owners must be distinct — the
 * component passes its React `useId()` as the owner.
 */

const dirtyOwners = new Set<string>()

/** Mark one owner dirty or clean; registering an already-clean owner is a no-op. */
export function setDirty(owner: string, dirty: boolean): void {
  if (dirty) {
    dirtyOwners.add(owner)
  } else {
    dirtyOwners.delete(owner)
  }
}

/** True while at least one registered owner holds unsaved work. */
export function hasUnsavedWork(): boolean {
  return dirtyOwners.size > 0
}

/** Clear every owner — the test seam that keeps the guard's state from leaking between tests. */
export function resetDirty(): void {
  dirtyOwners.clear()
}
