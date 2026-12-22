import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'
import { WeekTabs } from '../../../src/components/ui/WeekTabs.tsx'

/**
 * The planner's week navigation (ui-rework.md §11.3): tabs derived from the planning window, the
 * open week carrying the border-and-wash look, and an optional marker (the "now" tag) inside a
 * tab. `data-active` keeps the look and the test on one source.
 */
const ITEMS = [
  { label: 'This week · 23–29 Nov', value: '2026-11-23' },
  { label: 'Next week · 30 Nov – 6 Dec', value: '2026-11-30' },
]

describe('WeekTabs', () => {
  test('renders one tab per item with its label', () => {
    render(<WeekTabs value="2026-11-23" onChange={() => {}} items={ITEMS} />)

    expect(screen.getByRole('button', { name: /This week/ })).toBeDefined()
    expect(screen.getByRole('button', { name: /Next week/ })).toBeDefined()
  })

  test('marks the open week as active and the others as not', () => {
    render(<WeekTabs value="2026-11-30" onChange={() => {}} items={ITEMS} />)

    expect(screen.getByRole('button', { name: /Next week/ }).getAttribute('data-active')).toBe(
      'true',
    )
    expect(screen.getByRole('button', { name: /This week/ }).getAttribute('data-active')).toBe(
      'false',
    )
  })

  test('clicking a tab reports its value', () => {
    const seen: string[] = []
    render(<WeekTabs value="2026-11-23" onChange={(value) => seen.push(value)} items={ITEMS} />)

    fireEvent.click(screen.getByRole('button', { name: /Next week/ }))

    expect(seen).toEqual(['2026-11-30'])
  })

  test('a tab can carry a marker next to its label', () => {
    render(
      <WeekTabs
        value="2026-11-23"
        onChange={() => {}}
        items={[{ label: 'This week · 23–29 Nov', value: '2026-11-23', marker: 'now' }]}
      />,
    )

    expect(screen.getByText('now')).toBeDefined()
  })
})
