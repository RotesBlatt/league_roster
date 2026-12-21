import { describe, expect, test } from 'bun:test'
import { render, screen } from '@testing-library/react'
import { Inspector, InspectorBlock, InspectorLabel } from '../../../src/components/ui/Inspector.tsx'

/**
 * The inspector shell (ui-rework.md §11.3): a surface-2 panel with the block vocabulary —
 * muted uppercase labels and divider-separated blocks. Pages compose actions from the
 * Button primitive; here we pin that the shell and its vocabulary render.
 */
describe('Inspector', () => {
  test('renders the shell with its label and block vocabulary', () => {
    render(
      <Inspector>
        <InspectorLabel>Player</InspectorLabel>
        <InspectorBlock>Lee Sin</InspectorBlock>
      </Inspector>,
    )
    expect(screen.getByText('Player')).toBeDefined()
    expect(screen.getByText('Lee Sin')).toBeDefined()
  })
})
