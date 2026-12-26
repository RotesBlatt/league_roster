import { POOL_KINDS, type PoolKind } from '@lol/shared'

/**
 * The bands of one pool card, grouped by what they mean (champion-pools.md §7, amended 2026-11-26).
 *
 * `main`, `situational` and `blind` are what a player **can play**; `wip` is what they **want to
 * learn**. The page says so with a rule between the two groups — and the rule is decided here, as
 * data, because a divider written by hand between two JSX blocks is a layout decision that no test
 * can see and that drifts the moment a fifth kind appears.
 */

/** The list drawn apart: a plan, not something we can draft with today. */
export const DIVIDED_KIND: PoolKind = 'wip'

/** MAIN is the important list, so it gets the full-size icon. */
export const MAIN_CHIP_SIZE = 56
/** The other bands are secondary, so their icons are half the MAIN size. */
export const SECONDARY_CHIP_SIZE = 28

/** The champion icon size of a band: full for MAIN, half for the lower-importance bands. */
export function poolBandChipSize(kind: PoolKind): number {
  return kind === 'main' ? MAIN_CHIP_SIZE : SECONDARY_CHIP_SIZE
}

/** Gap between chips in a band. */
export const BAND_GAP = 6

/**
 * Rows of the pool board grid: one column head, one per band, one per divider and one age line.
 * Every column places its segments in these shared rows, so a band's label sits on the same line
 * across columns no matter how many chips wrap in any of them.
 */
export function poolBoardRowCount(groups: PoolBandGroup[] = poolBandGroups()): number {
  const bandRows = groups.reduce(
    (count, group) => count + group.kinds.length + (group.dividedFromAbove ? 1 : 0),
    0,
  )
  return 1 + bandRows + 1
}

export type PoolBandGroup = {
  /** In model order (`POOL_KINDS`), so the bands read the same as the API returns them. */
  kinds: PoolKind[]
  /** The page draws a divider **above** the group. False for the first group: a rule with nothing above it is a border. */
  dividedFromAbove: boolean
}

/**
 * Groups in drawing order. Takes the kinds as an argument only so a test can ask "what if there were
 * three" without mutating a module constant; the page always calls it with no argument.
 */
export function poolBandGroups(kinds: readonly PoolKind[] = POOL_KINDS): PoolBandGroup[] {
  const groups: PoolBandGroup[] = []

  const draftable = kinds.filter((kind) => kind !== DIVIDED_KIND)
  if (draftable.length > 0) groups.push({ kinds: draftable, dividedFromAbove: false })

  const divided = kinds.filter((kind) => kind === DIVIDED_KIND)
  // `groups.length > 0`: if the divided kind ever came first, it would get no rule above it
  if (divided.length > 0) groups.push({ kinds: divided, dividedFromAbove: groups.length > 0 })

  return groups
}
