import { afterEach, describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen } from '@testing-library/react'
import { WeekGridFrame } from '../../../src/components/planner/WeekGridFrame.tsx'

/**
 * The frame's day columns: the week grid draws all seven, the day view draws one. The geometry
 * (`visibleDays` + `columnsFor`) is unit-tested in `lib/planner/week-view.ts`; this proves the
 * frame actually honours the days it is given, and still defaults to the whole week so the desktop
 * grid is untouched.
 */

afterEach(cleanup)

const renderFrame = (days?: number[]) =>
  render(
    <MantineProvider>
      <WeekGridFrame label="Availability" days={days} renderCell={() => <div />} />
    </MantineProvider>,
  )

describe('WeekGridFrame day columns', () => {
  test('defaults to the whole week', () => {
    renderFrame()
    expect(screen.getByText('Mon')).toBeTruthy()
    expect(screen.getByText('Sun')).toBeTruthy()
  })

  test('renders only the day it is given', () => {
    renderFrame([3])
    expect(screen.getByText('Thu')).toBeTruthy()
    expect(screen.queryByText('Mon')).toBeNull()
    expect(screen.queryByText('Wed')).toBeNull()
  })

  test('renders a middle subset without the week edges', () => {
    renderFrame([1, 3, 5])
    expect(screen.getByText('Tue')).toBeTruthy()
    expect(screen.getByText('Thu')).toBeTruthy()
    expect(screen.getByText('Sat')).toBeTruthy()
    expect(screen.queryByText('Mon')).toBeNull()
  })
})

/**
 * The visible time range (ui-rework.md §11.3 slice 5): the grid runs 09:00 → 00:00 in 30-minute
 * rows, mono hour labels, and a 00:00 end tick after the last row. The stored data still covers the
 * whole day — this is the frame's slice, and `window-spans.ts` owns the same boundary.
 */
describe('WeekGridFrame time range', () => {
  test('the grid starts at 09:00 and paints nothing before it', () => {
    renderFrame()
    expect(screen.getByText('09:00')).toBeTruthy()
    expect(screen.queryByText('08:00')).toBeNull()
    expect(screen.queryByText('00:30')).toBeNull()
  })

  test('hours are labelled on the hour, and midnight gets an end tick', () => {
    renderFrame()
    expect(screen.getByText('18:00')).toBeTruthy()
    expect(screen.queryByText('18:30')).toBeNull()
    expect(screen.getByText('00:00')).toBeTruthy()
  })
})

/**
 * The row height is geometry too (ui-rework.md §5.4): below `md` the cells are painted with a thumb,
 * so the frame must hand every cell a row of at least 28 px instead of the dense desktop 16. The
 * value itself is `rowHeightFor` in `lib/planner/week-view.ts`; this proves the frame applies it.
 */
describe('WeekGridFrame row height', () => {
  const realMatchMedia = window.matchMedia

  afterEach(() => {
    window.matchMedia = realMatchMedia
  })

  // `useMediaQuery` starts desktop and flips to mobile in an effect, so the component renders twice.
  // Reading the committed DOM (not a push-during-render array) captures the settled state. Scoped to
  // the render container so a stale tree from another test can never leak in.
  const renderFrameWithHeights = () =>
    render(
      <MantineProvider>
        <WeekGridFrame
          label="Availability"
          renderCell={({ dayOfWeek, minute, rowHeight }) => (
            <div key={`${dayOfWeek}-${minute}`} data-row-height={rowHeight} />
          )}
        />
      </MantineProvider>,
    )

  const cellHeights = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('[data-row-height]')).map((el) =>
      Number(el.getAttribute('data-row-height')),
    )

  test('below md every cell is given a row of at least 28 px', () => {
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia

    const { container } = renderFrameWithHeights()
    const heights = cellHeights(container)
    expect(heights.length).toBeGreaterThan(0)
    expect(heights.every((height) => height >= 28)).toBe(true)
  })

  test('the desktop week keeps its dense 16 px rows', () => {
    const { container } = renderFrameWithHeights()
    const heights = cellHeights(container)
    expect(heights.length).toBeGreaterThan(0)
    expect(heights.every((height) => height === 16)).toBe(true)
  })
})
