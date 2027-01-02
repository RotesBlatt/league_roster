import type { RosterEntryDto } from '@lol/api/schema-types'
import { Box, Group, Menu, Paper, Stack, Switch, Text } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { MainTag, RankTags, RoleTag, UnreadableTag, UnverifiedTag } from '../Tags.tsx'
import { OverflowMenu } from '../ui/OverflowMenu.tsx'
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
                  {m.roster_role_unassigned()}
                </Text>
              )}
              <Text fw={500}>{entry.displayName}</Text>
              <RankTags ranks={entry.account?.ranks} />
              {!entry.isActive && (
                <Tag tone="muted" shape="chip">
                  {m.roster_inactive()}
                </Tag>
              )}
            </Group>

            <OverflowMenu
              label={m.roster_list_row_actions_aria({ name: entry.displayName })}
              width={280}
            >
              <Menu.Label>{m.roster_account_for_team()}</Menu.Label>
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
                    {m.roster_no_account()}
                  </Text>
                )}
              </Box>

              <Menu.Label>{m.roster_col_note()}</Menu.Label>
              <Box px="sm" pb="xs">
                <Text size="sm" c={entry.note ? undefined : 'dimmed'}>
                  {entry.note ?? '—'}
                </Text>
              </Box>

              {isCaptain ? (
                <Box px="sm" pb="xs">
                  <Switch
                    label={m.roster_on_roster()}
                    checked={entry.isActive}
                    onChange={(event) => onToggleActive(entry, event.currentTarget.checked)}
                  />
                </Box>
              ) : (
                <>
                  <Menu.Label>{m.roster_col_active()}</Menu.Label>
                  <Box px="sm" pb="xs">
                    <Text size="sm">
                      {entry.isActive ? m.roster_active_yes() : m.roster_active_no()}
                    </Text>
                  </Box>
                </>
              )}

              {isCaptain && (
                <>
                  <Menu.Divider />
                  <Menu.Item onClick={() => onEdit(entry)}>{m.roster_edit()}</Menu.Item>
                  <Menu.Item color="red" onClick={() => onRemove(entry)}>
                    {m.roster_remove_from_roster()}
                  </Menu.Item>
                </>
              )}
            </OverflowMenu>
          </Group>
        </Paper>
      ))}
    </Stack>
  )
}
