import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'
import { Combobox } from '../../../src/components/ui/Combobox.tsx'

/**
 * The console's combobox (matchday-form-ux.md §2): a typeable field with a suggestion list drawn
 * by the page. Focus opens the list, typing narrows it, arrows walk it and Enter picks — and free
 * text that matches no option stays in the field because the field is a real input.
 */
const options = [
  { value: 'Anes', label: 'Anes' },
  { value: 'Anestris', label: 'Anestris' },
  { value: 'Erster', label: 'Erster' },
]

const renderBox = (props: Partial<React.ComponentProps<typeof Combobox>> = {}) =>
  render(<Combobox label="Opponent" value="" onChange={() => {}} options={options} {...props} />)

const field = () => screen.getByRole('combobox', { name: 'Opponent' }) as HTMLInputElement

describe('Combobox', () => {
  test('the list is closed at rest and opens on focus', () => {
    renderBox()
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.focus(field())
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Anes',
      'Anestris',
      'Erster',
    ])
  })

  test('the open list is portaled to the body, so a scrolling container does not grow', () => {
    const { container } = render(
      <Combobox label="Opponent" value="" onChange={() => {}} options={options} />,
    )
    fireEvent.focus(field())

    const list = screen.getByRole('listbox')
    expect(container.contains(list)).toBe(false)
    expect(document.body.contains(list)).toBe(true)
  })

  test('typing reports the free text and keeps the list open', () => {
    const seen: string[] = []
    renderBox({ onChange: (value) => seen.push(value) })

    fireEvent.focus(field())
    fireEvent.change(field(), { target: { value: 'Brandneu' } })

    expect(seen).toEqual(['Brandneu'])
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  test('picking an option reports it and closes the list', () => {
    const seen: string[] = []
    renderBox({ onChange: (value) => seen.push(value) })

    fireEvent.focus(field())
    fireEvent.click(screen.getByRole('option', { name: 'Anestris' }))

    expect(seen).toEqual(['Anestris'])
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('the field drives the open list: arrows move, Enter picks', () => {
    const seen: string[] = []
    renderBox({ onChange: (value) => seen.push(value) })

    fireEvent.focus(field())
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    fireEvent.keyDown(field(), { key: 'Enter' })

    expect(seen).toEqual(['Anestris'])
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('Escape closes the list without changing the value', () => {
    const seen: string[] = []
    renderBox({ onChange: (value) => seen.push(value) })

    fireEvent.focus(field())
    fireEvent.keyDown(field(), { key: 'Escape' })

    expect(seen).toEqual([])
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('a click outside closes the list', () => {
    renderBox()
    fireEvent.focus(field())
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('the open and closed states are reported for the suggestion query', () => {
    const states: boolean[] = []
    renderBox({ onOpenChange: (open) => states.push(open) })

    fireEvent.focus(field())
    fireEvent.keyDown(field(), { key: 'Escape' })

    expect(states).toEqual([true, false])
  })
})
