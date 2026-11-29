import { describe, expect, test } from 'bun:test'
import { type BackfillStateView, backfillPanelView } from '../../src/lib/matches/backfill-view.ts'

/**
 * The backfill panel's copy and its gating (match-history.md §4.5, §9).
 *
 * What the server cannot decide for the client, and why this is a plain module:
 *
 * - **the copy is a rule.** A new team's table is empty, and the difference between "nothing has been
 *   loaded yet" and "loaded, and this team has only played three games" is the difference between a
 *   captain pressing the button and a captain thinking the page is broken.
 * - **the presets are the shared ones.** Typing 20/50/100 a second time in the UI is the drift
 *   `quick-wins.md` D1 already paid for once; the module reads `BACKFILL_PRESETS`.
 *
 * The server is still the rule (§4.5): a `409` is the answer to every start this view lets through
 * wrongly, because a disabled button is a hint.
 */

const started = (overrides: Partial<NonNullable<BackfillStateView>> = {}): BackfillStateView => ({
  games: 20,
  requestedAt: '2026-11-29T12:00:00Z',
  requestsSpent: 42,
  gamesStored: 84,
  progress: { status: 'running', accounts: 5, finished: 2, accountsRemaining: 3 },
  ...overrides,
})

describe('backfillPanelView — a team that has never loaded history', () => {
  test('a captain is offered the presets, and told why the table is empty', () => {
    const view = backfillPanelView({ state: null, isCaptain: true })

    expect(view.startable).toBe(true)
    expect(view.running).toBe(false)
    expect(view.presets).toEqual([20, 50, 100])
    expect(view.status).toBe('No history loaded yet')
    // the consequence, not just the state: today's games arrive on their own
    expect(view.detail).toContain('from now on')
  })

  test('a member reads the explanation but is offered nothing to press', () => {
    const view = backfillPanelView({ state: null, isCaptain: false })

    expect(view.startable).toBe(false)
    expect(view.status).toBe('No history loaded yet')
  })
})

describe('backfillPanelView — while a run is walking', () => {
  test('the count is accounts, because that is what the request is made of', () => {
    const view = backfillPanelView({ state: started(), isCaptain: true })

    expect(view.status).toBe('Loading history — 2 of 5 accounts')
    expect(view.running).toBe(true)
  })

  test('a captain cannot start a second run, because the server would refuse it', () => {
    const view = backfillPanelView({ state: started(), isCaptain: true })

    // the button must not offer an action whose only possible answer is 409
    expect(view.startable).toBe(false)
  })

  test('the presets stay on the panel, so they do not vanish under the pointer', () => {
    const view = backfillPanelView({ state: started(), isCaptain: true, startedGames: 20 })

    // disabling is the hint; removing the buttons mid-run leaves a captain wondering if the click
    // landed — and where the control went
    expect(view.presetsVisible).toBe(true)
  })

  test('the preset that was pressed keeps the spinner', () => {
    const view = backfillPanelView({ state: started(), isCaptain: true, startedGames: 20 })

    expect(view.loadingGames).toBe(20)
  })

  test('a press still on the wire spins before the state has caught up', () => {
    const view = backfillPanelView({
      state: started({
        progress: { status: 'done', accounts: 5, finished: 5, accountsRemaining: 0 },
      }),
      isCaptain: true,
      startedGames: 50,
      isStarting: true,
    })

    // the `202` and the refetch are two round trips; the button must not blink off between them
    expect(view.loadingGames).toBe(50)
  })

  test('a run this page did not start spins nothing', () => {
    const view = backfillPanelView({ state: started(), isCaptain: true })

    expect(view.loadingGames).toBeNull()
  })

  test('a member watching the same run is offered no presets', () => {
    const view = backfillPanelView({ state: started(), isCaptain: false })

    expect(view.presetsVisible).toBe(false)
  })

  test('the detail names the scope and what it has actually stored', () => {
    const view = backfillPanelView({ state: started(), isCaptain: true })

    // "20 per account" and 84 stored: ten members' shared games collapse, and saying both numbers
    // is what stops "84" reading as a bug
    expect(view.detail).toContain('20 games per account')
    expect(view.detail).toContain('84 games stored')
  })
})

describe('backfillPanelView — a finished run', () => {
  test('it says what was loaded, and offers a top-up', () => {
    const view = backfillPanelView({
      state: started({
        progress: { status: 'done', accounts: 5, finished: 5, accountsRemaining: 0 },
      }),
      isCaptain: true,
    })

    expect(view.status).toBe('History loaded')
    expect(view.running).toBe(false)
    // a second run is legitimate — "load 100 instead of 20" is a normal thing to want
    expect(view.startable).toBe(true)
    expect(view.presetsVisible).toBe(true)
    // once the walk is over, nothing spins: the button is pressable again
    expect(view.loadingGames).toBeNull()
  })
})

describe('backfillPanelView — defensive cases', () => {
  test('an empty run reads as never loaded, not as finished', () => {
    const view = backfillPanelView({
      state: started({
        progress: { status: 'empty', accounts: 0, finished: 0, accountsRemaining: 0 },
      }),
      isCaptain: true,
    })

    expect(view.status).toBe('No history loaded yet')
    expect(view.running).toBe(false)
  })

  test('the presets are the shared ones, not a second copy', () => {
    // importing the constant and comparing is the point: a change in `@lol/shared` must show here
    expect(backfillPanelView({ state: null, isCaptain: true }).presets).toEqual([20, 50, 100])
  })
})

/**
 * When the panel is worth a row on the page at all.
 *
 * A permanent "History loaded" line over a table that already has data is clutter for everyone who
 * did not ask, but hiding it from the captain would hide the only way to top a run up. Hence: shown
 * while it walks, shown to a captain, and shown to anyone when the table is empty — because that is
 * the one case where the panel is an explanation rather than a control.
 */
describe('backfillPanelView — visibility', () => {
  test('a member looking at a loaded team sees no row at all', () => {
    expect(
      backfillPanelView({
        state: started({
          progress: { status: 'done', accounts: 5, finished: 5, accountsRemaining: 0 },
        }),
        isCaptain: false,
      }).visible,
    ).toBe(false)
  })

  test('a captain keeps the row, because a top-up starts there', () => {
    expect(
      backfillPanelView({
        state: started({
          progress: { status: 'done', accounts: 5, finished: 5, accountsRemaining: 0 },
        }),
        isCaptain: true,
      }).visible,
    ).toBe(true)
  })

  test('a member sees it while it walks — that is how the empty table fills', () => {
    expect(backfillPanelView({ state: started(), isCaptain: false }).visible).toBe(true)
  })

  test('a member sees it on an empty table, where it is an explanation', () => {
    expect(backfillPanelView({ state: null, isCaptain: false }).visible).toBe(true)
  })
})
