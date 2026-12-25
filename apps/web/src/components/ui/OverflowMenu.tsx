import { ActionIcon, Menu } from '@mantine/core'
import { IconDotsVertical } from '@tabler/icons-react'
import type { ReactNode } from 'react'

/**
 * The shared overflow trigger (ui-rework.md §11.3): an icon-only ⋯ button whose accessible name
 * says what the menu is for, opening the caller's Mantine menu items in a portal. Pages and list
 * rows pass only the label, the width and the items.
 */
export function OverflowMenu({
  label,
  width = 180,
  children,
}: {
  label: string
  width?: number
  children: ReactNode
}) {
  return (
    <Menu position="bottom-end" width={width} withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" size="lg" aria-label={label}>
          <IconDotsVertical size={18} aria-hidden />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>{children}</Menu.Dropdown>
    </Menu>
  )
}
