import { describe, expect, test } from 'bun:test'
import { fireEvent, render, screen } from '@testing-library/react'
import { TimePicker } from '../../../src/components/ui/TimePicker.tsx'

/**
 * The console's time control (matchday-form-ux.md §2): a 24h list in fixed 15-minute steps
 * plus a typed `HH:MM` override. Clicking the field opens the list — like the date picker —
 * and the field keeps the keyboard. The control emits only valid values — bad typed text stays
 * visible in the field and is reported through `onInvalidChange`, while the value stays at
 * the last valid time, so nothing invalid can be submitted.
 */
const renderPicker = (props: Partial<React.ComponentProps<typeof TimePicker>> = {}) =>
  render(<TimePicker label="Start time" value="19:00" onChange={() => {}} {...props} />)

const field = () => screen.getByRole('combobox', { name: 'Start time' }) as HTMLInputElement

describe('TimePicker', () => {
  test('the value shows as HH:MM', () => {
    renderPicker()
    expect(field().value).toBe('19:00')
  })

  test('clicking the field opens the 24h list in 15-minute steps', () => {
    renderPicker()
    fireEvent.click(field())
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(96)
    expect(options[0]?.textContent).toBe('00:00')
    expect(options.at(-1)?.textContent).toBe('23:45')
  })

  test('the open list is portaled to the body, so a scrolling container does not grow', () => {
    const { container } = render(
      <TimePicker label="Start time" value="19:00" onChange={() => {}} />,
    )
    fireEvent.click(field())

    const list = screen.getByRole('listbox')
    expect(container.contains(list)).toBe(false)
    expect(document.body.contains(list)).toBe(true)
  })

  test('the field is the whole control — no chevron', () => {
    renderPicker()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  test('picking a time reports it and closes the list', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.click(field())
    fireEvent.click(screen.getByRole('option', { name: '20:15' }))

    expect(seen).toEqual(['20:15'])
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('typing a valid time reports the normalised value', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.change(field(), { target: { value: '9:30' } })
    expect(seen).toEqual(['09:30'])
  })

  test('bad typed text keeps the last valid value and reports invalid', () => {
    const seen: (string | null)[] = []
    const invalid: boolean[] = []
    renderPicker({
      onChange: (value) => seen.push(value),
      onInvalidChange: (state) => invalid.push(state),
    })

    fireEvent.change(field(), { target: { value: '25:00' } })

    expect(seen).toEqual([])
    expect(invalid).toEqual([true])
    // the typed text stays visible — the member sees what they typed
    expect(field().value).toBe('25:00')
  })

  test('fixing the text clears the invalid report', () => {
    const seen: (string | null)[] = []
    const invalid: boolean[] = []
    renderPicker({
      onChange: (value) => seen.push(value),
      onInvalidChange: (state) => invalid.push(state),
    })

    fireEvent.change(field(), { target: { value: '25:00' } })
    fireEvent.change(field(), { target: { value: '20:00' } })

    expect(invalid).toEqual([true, false])
    expect(seen).toEqual(['20:00'])
  })

  test('clearing the field reports null', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.change(field(), { target: { value: '' } })
    expect(seen).toEqual([null])
  })

  test('typing while the list is open still reports the value', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.click(field())
    fireEvent.change(field(), { target: { value: '20:00' } })

    expect(seen).toEqual(['20:00'])
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  test('Enter after typing keeps the typed time instead of a stale highlight', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.click(field())
    fireEvent.change(field(), { target: { value: '20:00' } })
    fireEvent.keyDown(field(), { key: 'Enter' })

    expect(seen.at(-1)).toBe('20:00')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('the field drives the open list: arrows move, Enter picks', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.click(field())
    // the keyboard starts where the value is, not at the top of the list
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    fireEvent.keyDown(field(), { key: 'Enter' })

    expect(seen).toEqual(['19:15'])
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('Escape closes the list', () => {
    renderPicker()
    fireEvent.click(field())
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
