import { BACKFILL_PRESETS, type BackfillProgress } from '@lol/shared'

/**
 * The backfill panel's copy and its gating (match-history.md §4.5, §9) — plain functions, no React
 * and no API client.
 *
 * Two rules live here rather than in a component, for the same reason `refresh-view.ts` exists:
 *
 * - **the copy is a rule.** A new team's table is empty, and "nothing has been loaded yet" must not
 *   read like "this team has played three games". That difference is whether a captain presses the
 *   button or files a bug.
 * - **the presets are the shared ones.** Retyping 20/50/100 in the UI is the drift `quick-wins.md`
 *   D1 already paid for; this module reads `BACKFILL_PRESETS` instead.
 *
 * The server is still the rule (§4.5): every start this view wrongly allows comes back `409`, because
 * a disabled button is a hint.
 */

/** The subset of `GET …/matches/backfill` this module needs. `null` means never asked. */
export type BackfillStateView = {
  games: number
  requestedAt: string
  requestsSpent: number
  gamesStored: number
  progress: BackfillProgress
} | null

export type BackfillPanelView = {
  /**
   * Whether the panel is worth a row on the page at all. False for a member looking at a team whose
   * history is already loaded: no control to offer and nothing to explain.
   */
  visible: boolean
  /** Whether the presets should be offered. False while a run walks, and false for a member. */
  startable: boolean
  presets: readonly number[]
  /** Always present: a team that has not loaded history needs to be told, not shown a blank panel. */
  status: string
  /** The line under it — counts while walking, the consequence when nothing has been loaded. */
  detail: string
  /** True while the run is unfinished, so the page knows to keep refetching (§4.5). */
  running: boolean
}

export function backfillPanelView({
  state,
  isCaptain,
}: {
  state: BackfillStateView
  isCaptain: boolean
}): BackfillPanelView {
  const presets = BACKFILL_PRESETS

  /**
   * `empty` is treated exactly like "never asked", because that is what it means to a reader: a
   * request with no accounts in it fetched nothing, and pretending it finished would be the lie the
   * status exists to prevent on the server side.
   */
  if (state === null || state.progress.status === 'empty') {
    return {
      // an empty table is the one case where the panel is an explanation rather than a control, so
      // every member sees it — only the captain gets something to press
      visible: true,
      startable: isCaptain,
      presets,
      status: 'No history loaded yet',
      // the honest consequence: today's games arrive on their own, only the past is missing
      detail:
        'The table fills from now on. A backfill loads the last games of every member’s accounts.',
      running: false,
    }
  }

  const { progress } = state
  const running = progress.status === 'running'

  return {
    // while it walks, watching it fill is the point; once it is done, the row is a captain's tool
    visible: running || isCaptain,
    // starting a second run while one walks can only answer 409, so it is not offered
    startable: isCaptain && !running,
    presets,
    status: running
      ? `Loading history — ${progress.finished} of ${progress.accounts} accounts`
      : 'History loaded',
    /**
     * Both numbers, because they answer different questions and their difference is not a bug: the
     * scope is per account, while a Flex game five members were in is stored once. Saying only the
     * second would make a captain ask why 20 × 5 came back as 20.
     */
    detail: `${state.games} games per account · ${state.gamesStored} games stored`,
    running,
  }
}
