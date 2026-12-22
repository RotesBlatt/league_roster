import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'
import { Select } from '../../../src/components/ui/Select.tsx'

/**
 * The console's select (ui-rework.md §11.3 slice 8): a console-drawn listbox, not a native
 * `<select>`. The platform popup is drawn by the OS and ignores the page's colours, so the whole
 * control is the page's: a button that opens a list the page styles.
 */
const OPTIONS = [
  { value: '2026-11-23', label: 'This week · 23–29 Nov' },
  { value: '2026-11-16', label: '16–22 Nov' },
]

const openList = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Past week' }))
  return screen.getByRole('listbox', { name: 'Past week' })
}

describe('Select', () => {
  test('the button is named by its label and shows the selected option', () => {
    render(<Select label="Past week" value="2026-11-16" onChange={() => {}} options={OPTIONS} />)

    const button = screen.getByRole('button', { name: 'Past week' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.textContent).toContain('16–22 Nov')
  })

  test('clicking the button opens a listbox with one option per item', () => {
    render(<Select label="Past week" value="2026-11-23" onChange={() => {}} options={OPTIONS} />)

    openList()
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(screen.getByRole('option', { name: '16–22 Nov' })).toBeDefined()
  })

  test('clicking an option reports its value and closes the list', () => {
    const seen: string[] = []
    render(
      <Select
        label="Past week"
        value="2026-11-23"
        onChange={(v) => seen.push(v)}
        options={OPTIONS}
      />,
    )

    openList()
    fireEvent.click(screen.getByRole('option', { name: '16–22 Nov' }))

    expect(seen).toEqual(['2026-11-16'])
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('the selected option is marked, and the others are not', () => {
    render(<Select label="Past week" value="2026-11-23" onChange={() => {}} options={OPTIONS} />)

    openList()
    expect(
      screen.getByRole('option', { name: 'This week · 23–29 Nov' }).getAttribute('aria-selected'),
    ).toBe('true')
    expect(screen.getByRole('option', { name: '16–22 Nov' }).getAttribute('aria-selected')).toBe(
      'false',
    )
  })

  test('escape closes the list without changing the value', () => {
    const seen: string[] = []
    render(
      <Select
        label="Past week"
        value="2026-11-23"
        onChange={(v) => seen.push(v)}
        options={OPTIONS}
      />,
    )

    const list = openList()
    fireEvent.keyDown(list, { key: 'Escape' })

    expect(screen.queryByRole('listbox')).toBeNull()
    expect(seen).toEqual([])
  })

  test('arrow keys move the active option and enter picks it', () => {
    const seen: string[] = []
    render(
      <Select
        label="Past week"
        value="2026-11-23"
        onChange={(v) => seen.push(v)}
        options={OPTIONS}
      />,
    )

    const list = openList()
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    fireEvent.keyDown(list, { key: 'Enter' })

    expect(seen).toEqual(['2026-11-16'])
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
