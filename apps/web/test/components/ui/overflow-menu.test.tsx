import { describe, expect, test } from 'bun:test'
import { MantineProvider, Menu } from '@mantine/core'
import { fireEvent, render, screen } from '@testing-library/react'
import { OverflowMenu } from '../../../src/components/ui/OverflowMenu.tsx'

/**
 * The shared row/action overflow trigger (ui-rework.md §11.3): one icon-only ⋯ button carrying the
 * accessible label, opening the caller's menu items in a portal.
 */
describe('OverflowMenu', () => {
  test('renders the labelled trigger and opens its menu items', async () => {
    render(
      <MantineProvider env="test">
        <OverflowMenu label="Actions for Alpha" width={220}>
          <Menu.Item>Copy link</Menu.Item>
        </OverflowMenu>
      </MantineProvider>,
    )

    const trigger = screen.getByRole('button', { name: 'Actions for Alpha' })
    expect(trigger.querySelector('svg[aria-hidden="true"]')).not.toBeNull()

    fireEvent.click(trigger)
    expect(await screen.findByRole('menuitem', { name: 'Copy link' })).toBeDefined()
  })
})
