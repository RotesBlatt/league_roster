import { describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { render, screen } from '@testing-library/react'
import { StatusPill } from '../../../src/components/ui/StatusPill.tsx'

function ui(node: React.ReactNode) {
  return render(<MantineProvider>{node}</MantineProvider>)
}

/**
 * The console's status pill (ui-rework.md §11.3): a quiet bordered capsule with a glowing dot,
 * carrying one informational fact. The tone comes from lib/ui/tone.ts, so this component never
 * names a palette hue.
 */
describe('StatusPill', () => {
  test('renders its fact with the tone it was given', () => {
    ui(<StatusPill tone="info">1 playable window</StatusPill>)

    const pill = screen.getByText('1 playable window')
    expect(pill.getAttribute('data-tone')).toBe('info')
  })

  test('carries a dot next to the fact', () => {
    const { container } = ui(<StatusPill tone="info">2 playable windows</StatusPill>)

    expect(container.querySelector('[data-dot]')).not.toBeNull()
  })
})
