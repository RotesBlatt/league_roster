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

const SIDE_OPTIONS = [
  { value: 'none', label: '–' },
  { value: 'blue', label: 'Blau' },
  { value: 'red', label: 'Rot' },
]

const CHAMPIONS = [
  { value: 'ahri', label: 'Ahri' },
  { value: 'ashe', label: 'Ashe' },
  { value: 'garen', label: 'Garen' },
]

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

  test('the open list is portaled to the body, so a scrolling container does not grow', () => {
    const { container } = render(
      <Select label="Past week" value="2026-11-23" onChange={() => {}} options={OPTIONS} />,
    )

    const list = openList()
    expect(container.contains(list)).toBe(false)
    expect(document.body.contains(list)).toBe(true)
  })

  test('ariaLabel names the button and the list when there is no visible label', () => {
    render(<Select ariaLabel="Side" value="blue" onChange={() => {}} options={SIDE_OPTIONS} />)

    const button = screen.getByRole('button', { name: 'Side' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    // the accessible name comes from the attribute alone — no label text is drawn
    expect(screen.queryByText('Side')).toBeNull()

    fireEvent.click(button)
    expect(screen.getByRole('listbox', { name: 'Side' })).toBeDefined()
  })

  test('the placeholder stands in while no option matches the value', () => {
    render(
      <Select
        label="Player"
        placeholder="Pick a player"
        value=""
        onChange={() => {}}
        options={SIDE_OPTIONS}
      />,
    )

    expect(screen.getByRole('button', { name: 'Player' }).textContent).toContain('Pick a player')
  })

  test('clearable reports the empty value, and hides itself when the value is already empty', () => {
    const seen: string[] = []
    const roles = [
      { value: 'win', label: 'W' },
      { value: 'loss', label: 'L' },
    ]
    const { rerender } = render(
      <Select label="Role" clearable value="win" onChange={(v) => seen.push(v)} options={roles} />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Clear Role' }))
    expect(seen).toEqual([''])

    rerender(
      <Select label="Role" clearable value="" onChange={(v) => seen.push(v)} options={roles} />,
    )
    expect(screen.queryByRole('button', { name: 'Clear Role' })).toBeNull()
  })

  test('searchable filters the list as the query changes', () => {
    render(<Select label="Champion" searchable value="" onChange={() => {}} options={CHAMPIONS} />)

    fireEvent.click(screen.getByRole('button', { name: 'Champion' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'as' } })

    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option', { name: 'Ashe' })).toBeDefined()
  })

  test('enter picks the active option of the filtered list', () => {
    const seen: string[] = []
    render(
      <Select
        label="Champion"
        searchable
        value=""
        onChange={(v) => seen.push(v)}
        options={CHAMPIONS}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Champion' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'as' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })

    expect(seen).toEqual(['ashe'])
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('a search without hits says so and offers no option', () => {
    render(<Select label="Champion" searchable value="" onChange={() => {}} options={CHAMPIONS} />)

    fireEvent.click(screen.getByRole('button', { name: 'Champion' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } })

    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('No matches')).toBeDefined()
  })
})
