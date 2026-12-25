import type { InviteDto } from '@lol/api/schema-types'
import { ActionIcon, Box, CopyButton, Group, Menu, Stack, Text } from '@mantine/core'
import { IconCheck, IconCopy, IconDotsVertical } from '@tabler/icons-react'
import { INVITE_TONES, inviteState } from '../../lib/team/invites.ts'
import { Tag } from '../ui/Tag.tsx'
import styles from './AdminList.module.css'

/**
 * The invites below the `md` breakpoint (ui-rework.md §5.1/§9.1): the table gets a mobile shape,
 * not a scrollbar. The row leads with the state chip, the note (or the link when there is no
 * note) and the uses; the link, copy, expiry and revoke live in the row's Menu. Pure
 * presentation: revoking arrives as a prop, so the page keeps owning the mutation.
 *
 * The table in AdminPage.tsx is the canonical rendering of these facts; this list mirrors it.
 */
export function InviteList({
  invites,
  onRevoke,
}: {
  invites: InviteDto[]
  onRevoke: (id: string) => void
}) {
  if (invites.length === 0) {
    return (
      <Text c="dimmed" ta="center" py="md">
        No invites yet.
      </Text>
    )
  }

  return (
    <Stack gap="sm">
      {invites.map((invite) => {
        const state = inviteState(invite)
        return (
          <div key={invite.id} className={styles.row}>
            <Group justify="space-between" wrap="nowrap" gap="sm" align="flex-start">
              <Group gap="sm" wrap="wrap" style={{ minWidth: 0 }}>
                <Tag tone={INVITE_TONES[state]} shape="chip">
                  {state}
                </Tag>
                <Text size="sm" fw={500}>
                  {invite.note ?? invite.path}
                </Text>
                <Text size="sm" c="dimmed">
                  {invite.uses}/{invite.maxUses}
                </Text>
              </Group>

              <Menu position="bottom-end" width={260} withinPortal>
                <Menu.Target>
                  <ActionIcon variant="subtle" size="lg" aria-label={`Actions for ${invite.path}`}>
                    <IconDotsVertical size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>Link</Menu.Label>
                  <Box px="sm" pb="xs">
                    <Text size="sm" ff="monospace">
                      {invite.path}
                    </Text>
                  </Box>
                  <CopyButton value={`${window.location.origin}${invite.path}`}>
                    {({ copied, copy }) => (
                      <Menu.Item
                        leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        onClick={copy}
                      >
                        {copied ? 'Copied' : 'Copy link'}
                      </Menu.Item>
                    )}
                  </CopyButton>

                  <Menu.Label>Expires</Menu.Label>
                  <Box px="sm" pb="xs">
                    <Text size="sm" c="dimmed" ff="monospace">
                      {invite.expiresAt ? new Date(invite.expiresAt).toLocaleDateString() : 'never'}
                    </Text>
                  </Box>

                  {state === 'active' && (
                    <>
                      <Menu.Divider />
                      <Menu.Item color="red" onClick={() => onRevoke(invite.id)}>
                        Revoke
                      </Menu.Item>
                    </>
                  )}
                </Menu.Dropdown>
              </Menu>
            </Group>
          </div>
        )
      })}
    </Stack>
  )
}
