import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import { SectionLabel } from '../../../src/components/ui/SectionLabel.tsx'
import { SectionPanel } from '../../../src/components/ui/SectionPanel.tsx'

/**
 * The shared section vocabulary (ui-rework.md §11.3): one micro uppercase label and one flat panel
 * carrying it, so no page redefines the 10px uppercase label or the panel padding.
 */
describe('SectionLabel', () => {
  test('renders an inline label by default', () => {
    render(<SectionLabel>Upcoming</SectionLabel>)

    const label = screen.getByText('Upcoming')
    expect(label.tagName).toBe('SPAN')
  })

  test('can be a heading or a block label, and keeps a caller class', () => {
    render(
      <>
        <SectionLabel as="h2">Player details</SectionLabel>
        <SectionLabel as="div" className="extra">
          Past
        </SectionLabel>
      </>,
    )

    expect(screen.getByRole('heading', { level: 2, name: 'Player details' })).toBeDefined()
    expect(screen.getByText('Past').className).toContain('extra')
  })
})

describe('SectionPanel', () => {
  test('renders its label as a heading above the content', () => {
    render(
      <SectionPanel label="League accounts">
        <p>content</p>
      </SectionPanel>,
    )

    expect(screen.getByRole('heading', { level: 2, name: 'League accounts' })).toBeDefined()
    expect(screen.getByText('content')).toBeDefined()
  })
})
