import { afterEach, describe, expect, jest, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AUTOSAVE_DELAY_MS, GridEditor } from '../../../src/components/planner/GridEditor.tsx'
import { emptyGrid, type Grid } from '../../../src/lib/planner/availability-grid.ts'

/**
 * One editor for both grids that save: the week's availability and the standing times.
 *
 * Saving happens on its own after a pause, so the grid carries no controls of its own. This test
 * is what keeps "the same" from meaning "looks similar today".
 */

afterEach(() => {
  cleanup()
  jest.useRealTimers()
})

const grid = (painted: boolean): Grid => {
  const next = emptyGrid()
  const monday = next[0]
  if (monday) monday[18] = painted
  return next
}

function renderEditor(overrides: Partial<Parameters<typeof GridEditor>[0]> = {}) {
  const calls = { save: 0, begin: 0 }
  const props = {
    label: 'Regular times grid',
    description: 'A week you have not answered yet starts from these times.',
    grid: grid(false),
    onBegin: () => {
      calls.begin++
    },
    onDrag: () => {},
    onEnd: () => {},
    dirty: true,
    saving: false,
    onSave: () => {
      calls.save++
    },
    ...overrides,
  }

  render(
    <MantineProvider>
      <GridEditor {...props} />
    </MantineProvider>,
  )

  return calls
}

describe('GridEditor', () => {
  test('the description sits above the grid, and there are no controls', () => {
    renderEditor()

    const gridEl = screen.getByLabelText('Regular times grid')

    expect(screen.getByText(/starts from these times/)).toBeDefined()
    expect(screen.getByText(/starts from these times/).compareDocumentPosition(gridEl)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    // saving happens on its own, so the only buttons on the page are the cells
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  test('the grid paints from the grid it is handed', () => {
    const calls = renderEditor({ grid: grid(true) })

    fireEvent.pointerDown(screen.getByRole('button', { name: /^Mon 09:00/ }))

    expect(calls.begin).toBe(1)
    expect(screen.getByRole('button', { name: /^Mon 09:00/ }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  test('a dirty grid saves itself after a pause, and a clean one never does', () => {
    jest.useFakeTimers()
    const calls = renderEditor({ dirty: true })

    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1)
    expect(calls.save).toBe(0)

    jest.advanceTimersByTime(1)
    expect(calls.save).toBe(1)

    cleanup()
    const clean = renderEditor({ dirty: false })
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS * 4)
    expect(clean.save).toBe(0)
  })

  test('a dated grid shows the dates; an undated one does not', () => {
    renderEditor({ label: 'Your availability', startsOn: '2026-11-23' })
    // the date under each day head, so "which Tuesday is this?" has an answer
    expect(screen.getByText('23.11')).toBeDefined()

    cleanup()
    renderEditor({ label: 'Regular times grid' })
    expect(screen.queryByText('23.11')).toBeNull()
  })

  test('a subset of days renders only those days, the rest of the week is not drawn', () => {
    renderEditor({ days: [3] })

    expect(screen.getByText('Thu')).toBeTruthy()
    expect(screen.queryByText('Mon')).toBeNull()
    expect(screen.queryByText('Sun')).toBeNull()
  })

  test("the paint grid outlines the week's playable windows", () => {
    renderEditor({
      windows: [{ start: 540, end: 600, count: 4, users: [], missing: [], dayOfWeek: 0 }],
    })

    const first = screen.getByRole('button', { name: /^Mon 09:00/ })
    expect(first.getAttribute('aria-label')).toBe('Mon 09:00–09:30 · playable window')
    expect(first.getAttribute('data-playable')).toBe('true')
    expect(first.getAttribute('data-window-start')).toBe('true')
    expect(first.getAttribute('data-window-end')).toBe('false')

    const middle = screen.getByRole('button', { name: /^Mon 09:30/ })
    expect(middle.getAttribute('aria-label')).toBe('Mon 09:30–10:00 · playable window')
    expect(middle.getAttribute('data-playable')).toBe('true')
    expect(middle.getAttribute('data-window-start')).toBe('false')

    // the window ends at 10:00, so the next slot is outside it
    expect(screen.getByRole('button', { name: /^Mon 10:00/ }).getAttribute('data-playable')).toBe(
      'false',
    )
  })

  test('a grid without windows marks nothing playable', () => {
    renderEditor()

    expect(screen.getByRole('button', { name: /^Mon 09:00/ }).getAttribute('data-playable')).toBe(
      'false',
    )
    // the exact range is in the accessible name, not only the title attribute
    expect(screen.getByRole('button', { name: /^Mon 09:00/ }).getAttribute('aria-label')).toBe(
      'Mon 09:00–09:30',
    )
  })
})
