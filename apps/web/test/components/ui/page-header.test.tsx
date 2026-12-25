import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import { PageHeader } from '../../../src/components/ui/PageHeader.tsx'

/**
 * The shared page header (ui-rework.md §11.3): every team page uses one h1 title at one scale,
 * with optional slots for a quiet meta line, a title accessory and right-side actions.
 */
describe('PageHeader', () => {
  test('renders the title as the page h1 with optional meta, accessory and actions', () => {
    render(
      <PageHeader
        title="Matches"
        meta="Europe/Berlin"
        accessory={<span>chip</span>}
        actions={<button type="button">Create</button>}
        testId="page-header"
      />,
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Matches' })).toBeDefined()
    expect(screen.getByTestId('page-header')).toBeDefined()
    expect(screen.getByText('Europe/Berlin')).toBeDefined()
    expect(screen.getByText('chip')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Create' })).toBeDefined()
  })

  test('omits optional slots', () => {
    const { container } = render(<PageHeader title="Admin" />)

    expect(screen.getByRole('heading', { level: 1, name: 'Admin' })).toBeDefined()
    expect(container.textContent).toBe('Admin')
  })
})
