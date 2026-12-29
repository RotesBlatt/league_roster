import { describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { fireEvent, render, screen } from '@testing-library/react'
import { DatePicker } from '../../../src/components/ui/DatePicker.tsx'

/**
 * The console's date control (matchday-form-ux.md §2): Mantine's `MaskedDateInput` styled down —
 * segmented `DD-MM-YYYY` fields, typeable, with the calendar dropdown. The value crossing the
 * wrapper's boundary is the stored format, `YYYY-MM-DD` (or null when empty): the form never
 * sees a `Date`, and the segments never leak a format of their own.
 */
const renderPicker = (props: Partial<React.ComponentProps<typeof DatePicker>> = {}) =>
  render(
    <MantineProvider>
      <DatePicker label="Date" value="2026-03-24" onChange={() => {}} {...props} />
    </MantineProvider>,
  )

const field = (name: string) => screen.getByRole('spinbutton', { name }) as HTMLInputElement

describe('DatePicker', () => {
  test('the value shows as DD-MM-YYYY segments', () => {
    renderPicker()
    expect(field('Day').value).toBe('24')
    expect(field('Month').value).toBe('03')
    expect(field('Year').value).toBe('2026')
  })

  test('the label names the control', () => {
    renderPicker()
    expect(screen.getByText('Date')).toBeTruthy()
  })

  test('the description sits between the label and the input', () => {
    renderPicker({ description: 'Optional — used for the team’s birthday list' })

    const label = screen.getByText('Date')
    const description = screen.getByText('Optional — used for the team’s birthday list')
    const input = field('Day')
    expect(
      description.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy()
    expect(
      description.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  test('typing a field reports the full date in the stored format', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.change(field('Day'), { target: { value: '2' } })
    expect(seen).toEqual(['2026-03-02'])
  })

  test('an empty value shows placeholders', () => {
    renderPicker({ value: null })
    expect(field('Day').value).toBe('')
    expect(field('Day').placeholder).toBe('--')
    expect(field('Year').placeholder).toBe('----')
  })

  test('clearing a complete date reports null, not a guess', () => {
    const seen: (string | null)[] = []
    renderPicker({ onChange: (value) => seen.push(value) })

    fireEvent.keyDown(field('Day'), { key: 'Backspace' })
    expect(seen).toEqual([null])
  })
})
