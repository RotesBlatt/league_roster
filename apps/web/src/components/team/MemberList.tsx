import type { MemberDto } from '@lol/api/schema-types'
import { ActionIcon, Box, Group, Menu, Stack, Text } from '@mantine/core'
import { IconDotsVertical } from '@tabler/icons-react'
import type { MemberPatch } from '../../lib/team/members.ts'
import { Tag } from '../ui/Tag.tsx'
import styles from './AdminList.module.css'

/**
 * The members below the `md` breakpoint (ui-rework.md §5.1/§9.1): the table gets a mobile shape,
 * not a scrollbar. The row leads with the name, the role tag and — only when it is not the
 * default — the disabled state; the email, the joined date and the actions live in the row's
 * Menu. Pure presentation: every mutation arrives as a prop, so the page keeps owning them.
 *
 * The table in AdminPage.tsx is the canonical rendering of these facts; this list mirrors it.
 */
export function MemberList({
  members,
  meId,
  onUpdate,
}: {
  members: MemberDto[]
  /** the caller's own id: his row must offer no way to disable himself */
  meId: string | undefined
  onUpdate: (id: string, patch: MemberPatch) => void
}) {
  return (
    <Stack gap="sm">
      {members.map((member) => (
        <div key={member.id} className={styles.row}>
          <Group justify="space-between" wrap="nowrap" gap="sm" align="flex-start">
            <Group gap="sm" wrap="wrap" style={{ minWidth: 0 }}>
              <Text fw={member.role === 'captain' ? 700 : 400}>{member.name}</Text>
              {member.role === 'captain' ? (
                <Tag tone="gold" shape="marker">
                  {member.role}
                </Tag>
              ) : (
                <Tag>{member.role}</Tag>
              )}
              {member.status === 'disabled' && (
                <Tag tone="danger" shape="chip">
                  {member.status}
                </Tag>
              )}
            </Group>

            <Menu position="bottom-end" width={260} withinPortal>
              <Menu.Target>
                <ActionIcon variant="subtle" size="lg" aria-label={`Actions for ${member.name}`}>
                  <IconDotsVertical size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Email</Menu.Label>
                <Box px="sm" pb="xs">
                  <Text size="sm" c="dimmed">
                    {member.email}
                  </Text>
                </Box>

                <Menu.Label>Joined</Menu.Label>
                <Box px="sm" pb="xs">
                  <Text size="sm" c="dimmed" ff="monospace">
                    {new Date(member.createdAt).toLocaleDateString()}
                  </Text>
                </Box>

                <Menu.Divider />

                {member.status === 'disabled' && (
                  <Menu.Item onClick={() => onUpdate(member.id, { status: 'active' })}>
                    Re-enable
                  </Menu.Item>
                )}
                <Menu.Item
                  onClick={() =>
                    onUpdate(member.id, {
                      role: member.role === 'captain' ? 'member' : 'captain',
                    })
                  }
                >
                  {member.role === 'captain' ? 'Demote' : 'Make captain'}
                </Menu.Item>
                {member.status === 'active' && member.id !== meId && (
                  <Menu.Item
                    color="red"
                    onClick={() => onUpdate(member.id, { status: 'disabled' })}
                  >
                    Disable
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </Group>
        </div>
      ))}
    </Stack>
  )
}
