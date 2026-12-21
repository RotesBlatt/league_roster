import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import { Panel } from '../../../src/components/ui/Panel.tsx'

/**
 * §11.3 surfaces: panels and side cards are one flat surface-2 shell the page slices compose into
 * (inspector, match detail, pool cards). It carries no layout of its own beyond the surface.
 */
describe('Panel', () => {
  test('renders its children inside the surface', () => {
    render(<Panel>Match detail</Panel>)

    expect(screen.getByText('Match detail')).toBeDefined()
  })

  test('passes div props through', () => {
    const { container } = render(<Panel aria-label="Inspector">x</Panel>)

    expect(container.querySelector('[aria-label="Inspector"]')).not.toBeNull()
  })
})
