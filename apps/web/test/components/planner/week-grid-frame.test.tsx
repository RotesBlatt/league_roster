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
