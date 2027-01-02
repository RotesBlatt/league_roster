import type { PoolPersonDto } from '@lol/api/schema-types'
import { m } from '@paraglide/messages.js'
import { getLocale, type Locale } from '@paraglide/runtime.js'
import { formatDate } from '../i18n/format.ts'

/**
 * The pool page's small decisions, as plain functions (champion-pools.md §7).
 *
 * Nothing here renders: "how full is the team's set of pools" and "how old is this opinion" are the
 * two sentences the page adds to the data, and they are the two that go wrong quietly (a completion
 * line that counts the wrong thing, an age that reads "1 days ago").
 */

type Lists = PoolPersonDto['lists']

/**
 * Does this person have any list filled at all? A cleared pool and a never-saved one look alike.
 *
 * `wip` is deliberately left out, here and in `poolCompletion`: the chase lines are about being able
 * to draft, and a list of champions somebody is *learning* is a plan, not a pool. Counting it would
 * silently stop chasing a player who is not draftable.
 */
export function hasAnyChampion(lists: Lists): boolean {
  return lists.main.length > 0 || lists.situational.length > 0 || lists.blind.length > 0
}

/**
 * The chase line: how many of the roster have filled anything.
 *
 * `null` when there is nobody to count (a team with no roster must not read "0 of 0 filled") **and
 * when everybody is done** — a finished chase is not information, it is furniture.
 */
export function poolCompletion(
  people: readonly Pick<PoolPersonDto, 'lists'>[],
  locale: Locale = getLocale(),
): {
  filled: number
  total: number
  text: string | null
} {
  const total = people.length
  const filled = people.filter((person) => hasAnyChampion(person.lists)).length

  // nothing to show when there is nothing to chase: an empty roster, or everybody done. "all 5
  // filled their pool" is a status line for a state nobody has to act on, sitting in the same space
  // as the sentence that does matter.
  if (total === 0 || filled === total) return { filled, total, text: null }
  if (filled === 0) return { filled, total, text: m.pools_completion_none({}, { locale }) }

  return {
    filled,
    total,
    text: m.pools_completion_some({ filled, total }, { locale }),
  }
}

/**
 * How many chips one column carries, across all four bands.
 *
 * The column header counts what the player has listed — a learning champion is still a champion in
 * the column. The draftable-only view is `hasAnyChampion`/`poolCompletion`, which answer a
 * different question.
 */
export function poolPickCount(lists: Lists): number {
  return lists.main.length + lists.situational.length + lists.blind.length + lists.wip.length
}

/**
 * Every chip across every pool on the page — the number the header's status pill carries.
 */
export function poolPickTotal(people: readonly Pick<PoolPersonDto, 'lists'>[]): number {
  return people.reduce((sum, person) => sum + poolPickCount(person.lists), 0)
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * "updated …" for one column, or `null` when the player never saved.
 *
 * `now` is passed in so the test does not have to fake a clock. A pool is an opinion: when it was
 * last touched is part of reading it correctly, which is why the pool header keeps `updatedAt` even
 * after a clear.
 */
export function poolAgeText(
  updatedAt: number | null,
  now: number,
  locale: Locale = getLocale(),
): string | null {
  if (updatedAt === null) return null

  const elapsed = now - updatedAt
  // a clock that disagrees with the server (or a save one second in the future) is not an age
  if (elapsed < MINUTE) return m.pools_age_just_now({}, { locale })
  if (elapsed < HOUR) return m.pools_age_min({ count: Math.floor(elapsed / MINUTE) }, { locale })
  if (elapsed < DAY) return m.pools_age_h({ count: Math.floor(elapsed / HOUR) }, { locale })

  const days = Math.floor(elapsed / DAY)
  if (days === 1) return m.pools_age_yesterday({}, { locale })
  if (days <= 14) return m.pools_age_days({ count: days }, { locale })

  // older than two weeks: the exact day is clearer than a bigger number
  const date = formatDate(updatedAt, locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
  return m.pools_age_on({ date }, { locale })
}
