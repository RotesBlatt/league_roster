import type { RosterEntryDto } from '@lol/api/schema-types'
import { ActionIcon, Box, Group, Menu, Paper, Stack, Switch, Text } from '@mantine/core'
import { IconDotsVertical } from '@tabler/icons-react'
import { MainTag, RankTags, RoleTag, UnreadableTag, UnverifiedTag } from '../Tags.tsx'
import { Tag } from '../ui/Tag.tsx'

/**
 * The roster below the `md` breakpoint (ui-rework.md §5.1): a table gets a mobile *shape*, not a
 * scrollbar. One primary line per player — role, name, ranks, state — and the secondary facts
 * plus the captain's actions in the row's Menu. Pure presentation: every mutation arrives as a
 * prop, so the page keeps owning the business.
 *
 * The table in RosterPage.tsx is the canonical rendering of these facts; this list mirrors it.
 * Keep the two in step when a fact or tag changes — drift here is the price of the mobile shape.
 */
export function RosterList({
  rows,
  isCaptain,
  onEdit,
  onRemove,
  onToggleActive,
}: {
  rows: RosterEntryDto[]
  isCaptain: boolean
  onEdit: (entry: RosterEntryDto) => void
  onRemove: (entry: RosterEntryDto) => void
  onToggleActive: (entry: RosterEntryDto, active: boolean) => void
}) {
  return (
    <Stack gap="sm">
      {rows.map((entry) => (
        <Paper key={entry.id} withBorder p="sm">
          <Group justify="space-between" wrap="nowrap" gap="sm" align="flex-start">
            <Group gap="sm" wrap="wrap" style={{ minWidth: 0 }}>
              {entry.role ? (
                <RoleTag role={entry.role} />
              ) : (
                <Text size="sm" c="dimmed">
                  unassigned
                </Text>
              )}
              <Text fw={500}>{entry.displayName}</Text>
              <RankTags ranks={entry.account?.ranks} />
              {!entry.isActive && (
                <Tag tone="muted" shape="chip">
                  inactive
                </Tag>
              )}
            </Group>

            <Menu position="bottom-end" width={280} withinPortal>
              <Menu.Target>
                <ActionIcon
                  variant="subtle"
                  size="lg"
                  aria-label={`${entry.displayName} row actions`}
                >
                  <IconDotsVertical size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Account for this team</Menu.Label>
                <Box px="sm" pb="xs">
                  {entry.account ? (
                    <Group gap="xs" wrap="wrap">
                      <Text size="sm">{`${entry.account.gameName}#${entry.account.tagLine}`}</Text>
                      {entry.account.isMain ? <MainTag /> : null}
                      <UnverifiedTag verifiedAt={entry.account.verifiedAt} />
                      <UnreadableTag unreadable={entry.account.unreadable} />
                    </Group>
                  ) : (
                    <Text size="sm" c="dimmed">
                      no account
                    </Text>
                  )}
                </Box>

                <Menu.Label>Note</Menu.Label>
                <Box px="sm" pb="xs">
                  <Text size="sm" c={entry.note ? undefined : 'dimmed'}>
                    {entry.note ?? '—'}
                  </Text>
                </Box>

                {isCaptain ? (
                  <Box px="sm" pb="xs">
                    <Switch
                      label="On the roster"
                      checked={entry.isActive}
                      onChange={(event) => onToggleActive(entry, event.currentTarget.checked)}
                    />
                  </Box>
                ) : (
                  <>
                    <Menu.Label>Active</Menu.Label>
                    <Box px="sm" pb="xs">
                      <Text size="sm">{entry.isActive ? 'yes' : 'no'}</Text>
                    </Box>
                  </>
                )}

                {isCaptain && (
                  <>
                    <Menu.Divider />
                    <Menu.Item onClick={() => onEdit(entry)}>Edit</Menu.Item>
                    <Menu.Item color="red" onClick={() => onRemove(entry)}>
                      Remove from roster
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Paper>
      ))}
    </Stack>
  )
}
