import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import { Button } from '../../../src/components/ui/Button.tsx'

/**
 * §11.3 button language: one filled gradient primary per view, ghost/secondary bordered, danger
 * ghost red. The variant is a data attribute so the look and the test cannot drift.
 */
describe('Button', () => {
  test('defaults to a ghost button with its accessible name', () => {
    render(<Button>Save roster</Button>)

    const button = screen.getByRole('button', { name: 'Save roster' })
    expect(button.getAttribute('data-variant')).toBe('ghost')
    expect(button.getAttribute('type')).toBe('button')
  })

  test('the variant prop picks the look', () => {
    render(
      <>
        <Button variant="primary">Create matchday</Button>
        <Button variant="danger">Remove</Button>
      </>,
    )

    expect(
      screen.getByRole('button', { name: 'Create matchday' }).getAttribute('data-variant'),
    ).toBe('primary')
    expect(screen.getByRole('button', { name: 'Remove' }).getAttribute('data-variant')).toBe(
      'danger',
    )
  })

  test('a form submit keeps its type', () => {
    render(<Button type="submit">Send</Button>)

    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('type')).toBe('submit')
  })

  test('loading disables the button and marks it busy', () => {
    render(<Button loading>Add account</Button>)

    const button = screen.getByRole('button', { name: 'Add account' })
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')
  })
})
