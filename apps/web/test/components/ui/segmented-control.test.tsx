import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'
import { SegmentedControl } from '../../../src/components/ui/SegmentedControl.tsx'

/**
 * The planner's view switch (ui-rework.md §11.3): one segmented control per choice set, the
 * active segment carries the gradient, and `data-active` keeps the look and the test on one
 * source.
 */
const ITEMS = [
  { label: 'My availability', value: 'paint' },
  { label: 'Team view', value: 'playable' },
  { label: 'Regular times', value: 'regular' },
]

describe('SegmentedControl', () => {
  test('renders one button per item with its label', () => {
    render(<SegmentedControl value="paint" onChange={() => {}} items={ITEMS} />)

    expect(screen.getByRole('button', { name: 'My availability' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Team view' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Regular times' })).toBeDefined()
  })

  test('marks the selected segment as active and the others as not', () => {
    render(<SegmentedControl value="playable" onChange={() => {}} items={ITEMS} />)

    expect(screen.getByRole('button', { name: 'Team view' }).getAttribute('data-active')).toBe(
      'true',
    )
    expect(
      screen.getByRole('button', { name: 'My availability' }).getAttribute('data-active'),
    ).toBe('false')
  })

  test('clicking a segment reports its value', () => {
    const seen: string[] = []
    render(<SegmentedControl value="paint" onChange={(value) => seen.push(value)} items={ITEMS} />)

    fireEvent.click(screen.getByRole('button', { name: 'Regular times' }))

    expect(seen).toEqual(['regular'])
  })

  test('clicking the active segment still reports it, so the parent stays the single source', () => {
    const seen: string[] = []
    render(<SegmentedControl value="paint" onChange={(value) => seen.push(value)} items={ITEMS} />)

    fireEvent.click(screen.getByRole('button', { name: 'My availability' }))

    expect(seen).toEqual(['paint'])
  })
})
