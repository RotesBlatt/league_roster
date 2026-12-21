import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import { MetricCard } from '../../../src/components/ui/MetricCard.tsx'

/**
 * §11.3 metric strip: flat surface-3 card with an accent icon tile, a 10px uppercase label, a
 * 24px value and dim meta. The accent is a data attribute; the icon is decorative.
 */
describe('MetricCard', () => {
  test('renders label, value and meta as text', () => {
    render(<MetricCard label="Games" value="42" meta="last 7 days" />)

    expect(screen.getByText('Games')).toBeDefined()
    expect(screen.getByText('42')).toBeDefined()
    expect(screen.getByText('last 7 days')).toBeDefined()
  })

  test('meta is optional', () => {
    render(<MetricCard label="Wins" value="7" />)

    expect(screen.getByText('7')).toBeDefined()
  })

  test('the icon is decorative and the accent defaults to violet', () => {
    render(<MetricCard label="Winrate" value="54%" icon={<svg data-testid="glyph" />} />)

    expect(screen.getByTestId('glyph').closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByText('Winrate').closest('[data-accent]')?.getAttribute('data-accent')).toBe(
      'violet',
    )
  })

  test('the accent prop reaches the card', () => {
    render(<MetricCard accent="cyan" label="Playable" value="3" />)

    expect(screen.getByText('Playable').closest('[data-accent]')?.getAttribute('data-accent')).toBe(
      'cyan',
    )
  })
})
