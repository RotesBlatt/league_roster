import type { RosterEntryDto } from '@lol/api/schema-types'
import type { Role } from '@lol/shared'
import { ROLE_LABELS, ROLES } from '@lol/shared'
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Modal,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { IconDots, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import type { MouseEvent } from 'react'
import { useState } from 'react'
import { useParams } from 'react-router'
import {
  useAddRosterEntry,
  useMe,
  useMembers,
  useMyTeams,
  useRemoveRosterEntry,
  useRoster,
  useUpdateRosterEntry,
} from '../api/hooks.ts'
import { MainTag, RankTags, RoleTag, UnreadableTag, UnverifiedTag } from '../components/Tags.tsx'
import { RosterList } from '../components/team/RosterList.tsx'
import { Button as UiButton } from '../components/ui/Button.tsx'
import { DataTable } from '../components/ui/DataTable.tsx'
import { Inspector, InspectorBlock, InspectorLabel } from '../components/ui/Inspector.tsx'
import { RankEmblem } from '../components/ui/RankEmblem.tsx'
import { QUEUE_SHORT_LABELS, rankLabel } from '../lib/profile/rank.ts'
import {
  defaultAccountId,
  accountOptions as optionsFor,
  pickableMembers,
} from '../lib/team/roster-form.ts'
import { rosterStatusSummary } from '../lib/team/roster-summary.ts'
import { currentTeam } from '../lib/team/route.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'
import styles from './RosterPage.module.css'

const roleData = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/**
 * The roster is a **join**, and this page is where it shows: name and accounts come from the
 * player, the note / active flag / position override / **account used for this team** from the
 * captain (player-profiles.md §2, §10).
 *
 * No name field and no Riot ID field here, on purpose: a captain who could edit them would be
 * editing somebody else's profile.
 */
export function RosterPage() {
  const { slug = '' } = useParams()
  const me = useMe()
  const roster = useRoster(slug)
  const members = useMembers(slug)
  const add = useAddRosterEntry(slug)
  const update = useUpdateRosterEntry(slug)
  const remove = useRemoveRosterEntry(slug)
  const isCaptain = me.data?.role === 'captain'
  const teamName = currentTeam(useMyTeams().data ?? [], slug)?.name ?? slug ?? 'Team'

  // the selected row drives the inspector (slice 4); the first row starts selected
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<RosterEntryDto | null>(null)
  const [confirming, setConfirming] = useState<RosterEntryDto | null>(null)

  const [userId, setUserId] = useState<string | null>(null)
  const [accountId, setAccountId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [roleOverride, setRoleOverride] = useState<Role | null>(null)
  const [isActive, setIsActive] = useState(true)

  const rows = roster.data ?? []
  const selected = rows.find((entry) => entry.id === selectedId) ?? rows[0] ?? null

  /** Two rank columns only when at least one queue has a rank; otherwise one plain fallback. */
  const hasRank = Boolean(selected?.account?.ranks?.solo || selected?.account?.ranks?.flex)

  /** Row click selects; clicks on a control inside the row (switch, menu) do not. */
  const selectRow = (event: MouseEvent<HTMLTableRowElement>) => {
    if ((event.target as HTMLElement).closest('button, input, [role="menu"]')) return
    const id = event.currentTarget.getAttribute('data-row-id')
    if (id) setSelectedId(id)
  }
  // below the declared `md` breakpoint the table is not rendered, a list replaces it (§5.1)
  const isMobile = useIsMobile()
  const memberList = members.data ?? []
  const memberOf = (id: string) => memberList.find((member) => member.id === id)

  const pickable = pickableMembers(memberList, rows).map((member) => ({
    value: member.id,
    label: member.name,
  }))

  /** The accounts the captain may choose from — always the member's own. */
  const accountOptions = (forUserId: string | null) =>
    optionsFor(forUserId ? memberOf(forUserId) : undefined)

  const onError = (error: Error) => notifications.show({ message: error.message, color: 'red' })

  const openAdd = () => {
    setUserId(null)
    setAccountId(null)
    setNote('')
    setRoleOverride(null)
    setAdding(true)
  }

  /** Picking a member preselects his main account; the captain may choose another. */
  const pickMember = (id: string | null) => {
    setUserId(id)
    setAccountId(defaultAccountId(id ? memberOf(id) : undefined))
  }

  const openEdit = (entry: RosterEntryDto) => {
    setEditing(entry)
    setAccountId(entry.account?.id ?? null)
    setNote(entry.note ?? '')
    setRoleOverride(entry.role)
    setIsActive(entry.isActive)
  }

  const submitAdd = () => {
    if (!userId) return
    add.mutate(
      { userId, accountId, note: note || null, roleOverride },
      {
        onSuccess: () => {
          setAdding(false)
          notifications.show({ message: 'Added to the roster', color: 'brand' })
        },
        onError,
      },
    )
  }

  const submitEdit = () => {
    if (!editing) return
    update.mutate(
      { id: editing.id, accountId, note: note || null, roleOverride, isActive },
      {
        onSuccess: () => {
          setEditing(null)
          notifications.show({ message: 'Roster entry updated', color: 'brand' })
        },
        onError,
      },
    )
  }

  const confirmRemove = () => {
    if (!confirming) return
    remove.mutate(confirming.id, {
      onSuccess: () => {
        setConfirming(null)
        notifications.show({ message: 'Removed from the roster', color: 'brand' })
      },
      onError,
    })
  }

  return (
    <Stack gap="md">
      <div className={styles.headerRow}>
        <div>
          <div className={styles.crumb}>Team {teamName} / Roster</div>
          <h1 className={styles.title}>Roster</h1>
        </div>
        <div className={styles.headerActions}>
          {rows.length > 0 && (
            <span className={styles.statusPill}>
              <span className={styles.statusDot} />
              {rosterStatusSummary(rows)}
            </span>
          )}
          {isCaptain && (
            <UiButton variant="primary" onClick={openAdd}>
              <IconPlus size={15} /> Add from team
            </UiButton>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <Text c="dimmed">
          Nobody on the roster yet. Members join the team with an invite link; then add them here.
        </Text>
      ) : isMobile ? (
        <RosterList
          rows={rows}
          isCaptain={isCaptain}
          onEdit={openEdit}
          onRemove={setConfirming}
          onToggleActive={(entry, active) =>
            update.mutate({ id: entry.id, isActive: active }, { onError })
          }
        />
      ) : (
        <div className={styles.grid}>
          <DataTable>
            <Table verticalSpacing="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Player</Table.Th>
                  <Table.Th>Role</Table.Th>
                  <Table.Th>Account</Table.Th>
                  <Table.Th>Note</Table.Th>
                  <Table.Th>Active</Table.Th>
                  {isCaptain && <Table.Th w={88} />}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((entry) => (
                  <Table.Tr
                    key={entry.id}
                    data-row-id={entry.id}
                    data-selected={entry.id === selected?.id ? 'true' : undefined}
                    onClick={selectRow}
                  >
                    <Table.Td>
                      <Text fw={500}>{entry.displayName}</Text>
                    </Table.Td>
                    <Table.Td>
                      {entry.role ? (
                        <RoleTag role={entry.role} />
                      ) : (
                        <Text size="sm" c="dimmed">
                          unassigned
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {entry.account ? (
                        <Group gap="xs">
                          <Text size="sm">{`${entry.account.gameName}#${entry.account.tagLine}`}</Text>
                          {entry.account.isMain ? <MainTag /> : null}
                          <UnverifiedTag verifiedAt={entry.account.verifiedAt} />
                          <UnreadableTag unreadable={entry.account.unreadable} />
                          {/* "if possible": the snapshot of *this* team's account, queue included */}
                          <RankTags ranks={entry.account.ranks} />
                        </Group>
                      ) : (
                        <Text size="sm" c="dimmed">
                          no account
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" c={entry.note ? undefined : 'dimmed'}>
                        {entry.note ?? '—'}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {isCaptain ? (
                        <Switch
                          checked={entry.isActive}
                          onChange={(event) =>
                            update.mutate(
                              { id: entry.id, isActive: event.currentTarget.checked },
                              { onError },
                            )
                          }
                          aria-label={`${entry.displayName} active`}
                        />
                      ) : (
                        <Text size="sm" c="dimmed">
                          {entry.isActive ? 'yes' : 'no'}
                        </Text>
                      )}
                    </Table.Td>
                    {isCaptain && (
                      <Table.Td align="right">
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon
                              variant="subtle"
                              aria-label={`Row actions for ${entry.displayName}`}
                            >
                              <IconDots size={16} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            <Menu.Item
                              leftSection={<IconPencil size={14} />}
                              onClick={() => openEdit(entry)}
                            >
                              Edit
                            </Menu.Item>
                            <Menu.Item
                              color="red"
                              leftSection={<IconTrash size={14} />}
                              onClick={() => setConfirming(entry)}
                            >
                              Remove
                            </Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      </Table.Td>
                    )}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </DataTable>

          {selected && (
            <Inspector role="region" aria-label="Selected player">
              <InspectorLabel>Selected player</InspectorLabel>
              <div className={styles.inspectHead}>
                <span className={styles.avatar} aria-hidden="true">
                  {selected.displayName.charAt(0)}
                </span>
                <div>
                  <div className={styles.inspectName}>{selected.displayName}</div>
                  <div className={styles.inspectMeta}>
                    {selected.role ? ROLE_LABELS[selected.role] : 'Unassigned'} ·{' '}
                    {selected.account
                      ? `${selected.account.gameName}#${selected.account.tagLine}`
                      : 'no account'}
                  </div>
                </div>
              </div>

              <InspectorBlock>
                <InspectorLabel>Ranks</InspectorLabel>
                {hasRank ? (
                  <div className={styles.rankCols}>
                    {(['solo', 'flex'] as const).map((queue) => {
                      const rank = selected.account?.ranks?.[queue]
                      return (
                        <div className={styles.rankCol} key={queue}>
                          <span className={styles.rankQueue}>
                            {
                              QUEUE_SHORT_LABELS[
                                queue === 'solo' ? 'RANKED_SOLO_5x5' : 'RANKED_FLEX_SR'
                              ]
                            }
                          </span>
                          {rank ? (
                            <span className={styles.rankValue}>
                              <RankEmblem tier={rank.tier} size={80} />
                              <span className={styles.mono}>{rankLabel(rank)}</span>
                            </span>
                          ) : (
                            <span className={styles.rankEmpty}>no rank in this queue</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <span className={styles.mono}>{selected.account ? 'Unranked' : '—'}</span>
                )}
              </InspectorBlock>

              <InspectorBlock>
                <InspectorLabel>Team note</InspectorLabel>
                <p className={styles.note}>{selected.note ?? '—'}</p>
              </InspectorBlock>

              <InspectorBlock>
                <InspectorLabel>Marks</InspectorLabel>
                {selected.account ? (
                  <Group gap={4} wrap="wrap">
                    {selected.account.isMain ? <MainTag /> : null}
                    <UnverifiedTag verifiedAt={selected.account.verifiedAt} />
                    <UnreadableTag unreadable={selected.account.unreadable} />
                  </Group>
                ) : (
                  <Text size="sm" c="dimmed">
                    no account on this team
                  </Text>
                )}
              </InspectorBlock>
            </Inspector>
          )}
        </div>
      )}

      <Modal opened={adding} onClose={() => setAdding(false)} title="Add a team member">
        <Stack>
          <Select
            label="Member"
            description="Only people who already joined this team can be added"
            data={pickable}
            value={userId}
            onChange={pickMember}
            searchable
            nothingFoundMessage="Everyone on the team is already on the roster"
          />
          <Select
            label="Account for this team"
            description="Defaults to his main — pick another if he plays on a different account here"
            data={accountOptions(userId)}
            value={accountId}
            onChange={setAccountId}
            clearable
            placeholder={userId ? 'His main account' : 'Pick a member first'}
            disabled={!userId}
          />
          <Select
            label="Role override"
            description="Optional — blank uses the position the player stated"
            data={roleData}
            value={roleOverride}
            onChange={(value) => setRoleOverride(value as Role | null)}
            clearable
          />
          <TextInput
            label="Note"
            placeholder="sub, coach, …"
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button onClick={submitAdd} disabled={!userId} loading={add.isPending}>
              Add
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={editing !== null} onClose={() => setEditing(null)} title="Edit roster entry">
        <Stack>
          <Select
            label="Account for this team"
            description="Blank follows his main account"
            data={accountOptions(editing?.userId ?? null)}
            value={accountId}
            onChange={setAccountId}
            clearable
            placeholder="His main account"
          />
          <Select
            label="Role override"
            description="Blank uses the position the player stated"
            data={roleData}
            value={roleOverride}
            onChange={(value) => setRoleOverride(value as Role | null)}
            clearable
          />
          <TextInput
            label="Note"
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
          <Switch
            label="On the roster"
            checked={isActive}
            onChange={(event) => setIsActive(event.currentTarget.checked)}
          />
          <Group justify="flex-end">
            <Button onClick={submitEdit} loading={update.isPending}>
              Save
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={confirming !== null}
        onClose={() => setConfirming(null)}
        title="Remove from the roster?"
      >
        <Stack>
          <Text size="sm">
            {confirming?.displayName} will be removed from this team’s roster. His profile and
            accounts stay untouched.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button color="red" onClick={confirmRemove} loading={remove.isPending}>
              Remove from roster
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  )
}
