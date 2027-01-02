import type { RosterEntryDto } from '@lol/api/schema-types'
import type { Role } from '@lol/shared'
import { QUEUES, ROLES } from '@lol/shared'
import {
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
import { m } from '@paraglide/messages.js'
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { useState } from 'react'
import { useParams } from 'react-router'
import {
  useAddRosterEntry,
  useMe,
  useMembers,
  useRemoveRosterEntry,
  useRoster,
  useUpdateRosterEntry,
} from '../api/hooks.ts'
import { MainTag, RankTags, RoleTag, UnreadableTag, UnverifiedTag } from '../components/Tags.tsx'
import { RosterList } from '../components/team/RosterList.tsx'
import { Button as UiButton } from '../components/ui/Button.tsx'
import { DataTable } from '../components/ui/DataTable.tsx'
import { Inspector, InspectorBlock, InspectorLabel } from '../components/ui/Inspector.tsx'
import { OverflowMenu } from '../components/ui/OverflowMenu.tsx'
import { PageHeader } from '../components/ui/PageHeader.tsx'
import { RankEmblem } from '../components/ui/RankEmblem.tsx'
import { StatusPill } from '../components/ui/StatusPill.tsx'
import { ROLE_LABELS } from '../lib/labels.ts'
import { QUEUE_SHORT_LABELS, rankLabel, rankLpText } from '../lib/profile/rank.ts'
import {
  defaultAccountId,
  accountOptions as optionsFor,
  pickableMembers,
} from '../lib/team/roster-form.ts'
import { rosterStatusSummary } from '../lib/team/roster-summary.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'
import styles from './RosterPage.module.css'

const roleData = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))

type RosterModal =
  | { kind: 'add' }
  | { kind: 'edit'; entry: RosterEntryDto }
  | { kind: 'remove'; entry: RosterEntryDto }

type RosterDraft = {
  userId: string | null
  accountId: string | null
  note: string
  roleOverride: Role | null
  isActive: boolean
}

const emptyDraft: RosterDraft = {
  userId: null,
  accountId: null,
  note: '',
  roleOverride: null,
  isActive: true,
}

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

  // the selected row drives the inspector (slice 4); the first row starts selected
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [modal, setModal] = useState<RosterModal | null>(null)
  const [draft, setDraft] = useState<RosterDraft>(emptyDraft)

  const patchDraft = (patch: Partial<RosterDraft>) =>
    setDraft((current) => ({ ...current, ...patch }))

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

  /** A focused row selects with Enter/Space; keys on a control inside the row stay its own. */
  const selectRowFromKeyboard = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if ((event.target as HTMLElement).closest('button, input, [role="menu"], a')) return
    event.preventDefault()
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
    setDraft(emptyDraft)
    setModal({ kind: 'add' })
  }

  /** Picking a member preselects his main account; the captain may choose another. */
  const pickMember = (id: string | null) => {
    patchDraft({ userId: id, accountId: defaultAccountId(id ? memberOf(id) : undefined) })
  }

  const openEdit = (entry: RosterEntryDto) => {
    setDraft({
      userId: entry.userId,
      accountId: entry.account?.id ?? null,
      note: entry.note ?? '',
      roleOverride: entry.role,
      isActive: entry.isActive,
    })
    setModal({ kind: 'edit', entry })
  }

  const submitAdd = () => {
    if (!draft.userId) return
    add.mutate(
      {
        userId: draft.userId,
        accountId: draft.accountId,
        note: draft.note || null,
        roleOverride: draft.roleOverride,
      },
      {
        onSuccess: () => {
          setModal(null)
          notifications.show({ message: m.roster_notify_added(), color: 'brand' })
        },
        onError,
      },
    )
  }

  const submitEdit = () => {
    if (modal?.kind !== 'edit') return
    update.mutate(
      {
        id: modal.entry.id,
        accountId: draft.accountId,
        note: draft.note || null,
        roleOverride: draft.roleOverride,
        isActive: draft.isActive,
      },
      {
        onSuccess: () => {
          setModal(null)
          notifications.show({ message: m.roster_notify_updated(), color: 'brand' })
        },
        onError,
      },
    )
  }

  const confirmRemove = () => {
    if (modal?.kind !== 'remove') return
    remove.mutate(modal.entry.id, {
      onSuccess: () => {
        setModal(null)
        notifications.show({ message: m.roster_notify_removed(), color: 'brand' })
      },
      onError,
    })
  }

  const adding = modal?.kind === 'add'
  const editing = modal?.kind === 'edit' ? modal.entry : null
  const confirming = modal?.kind === 'remove' ? modal.entry : null

  return (
    <Stack gap="md">
      <PageHeader
        title={m.roster_page_title()}
        actions={
          <>
            {rows.length > 0 && <StatusPill tone="success">{rosterStatusSummary(rows)}</StatusPill>}
            {isCaptain && (
              <UiButton variant="primary" onClick={openAdd}>
                <IconPlus size={15} /> {m.roster_add_from_team()}
              </UiButton>
            )}
          </>
        }
      />

      {rows.length === 0 ? (
        <Text c="dimmed">{m.roster_empty()}</Text>
      ) : isMobile ? (
        <RosterList
          rows={rows}
          isCaptain={isCaptain}
          onEdit={openEdit}
          onRemove={(entry) => setModal({ kind: 'remove', entry })}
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
                  <Table.Th>{m.roster_col_player()}</Table.Th>
                  <Table.Th>{m.roster_col_role()}</Table.Th>
                  <Table.Th>{m.roster_col_account()}</Table.Th>
                  <Table.Th>{m.roster_col_note()}</Table.Th>
                  <Table.Th w={72}>{m.roster_col_active()}</Table.Th>
                  {isCaptain && <Table.Th w={44} />}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((entry) => (
                  <Table.Tr
                    key={entry.id}
                    data-row-id={entry.id}
                    data-selected={entry.id === selected?.id ? 'true' : undefined}
                    tabIndex={0}
                    onClick={selectRow}
                    onKeyDown={selectRowFromKeyboard}
                  >
                    <Table.Td>
                      <Text fw={500}>{entry.displayName}</Text>
                    </Table.Td>
                    <Table.Td>
                      {entry.role ? (
                        <RoleTag role={entry.role} />
                      ) : (
                        // the cell says "unassigned" lowercase; the inspector's meta line
                        // capitalizes it, so the two casings are two messages
                        <Text size="sm" c="dimmed">
                          {m.roster_role_unassigned()}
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
                          {m.roster_no_account()}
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
                          aria-label={m.roster_active_aria({ name: entry.displayName })}
                        />
                      ) : (
                        <Text size="sm" c="dimmed">
                          {entry.isActive ? m.roster_active_yes() : m.roster_active_no()}
                        </Text>
                      )}
                    </Table.Td>
                    {isCaptain && (
                      <Table.Td align="right">
                        <OverflowMenu
                          label={m.roster_row_actions_aria({ name: entry.displayName })}
                        >
                          <Menu.Item
                            leftSection={<IconPencil size={14} />}
                            onClick={() => openEdit(entry)}
                          >
                            {m.roster_edit()}
                          </Menu.Item>
                          <Menu.Item
                            color="red"
                            leftSection={<IconTrash size={14} />}
                            onClick={() => setModal({ kind: 'remove', entry })}
                          >
                            {m.roster_remove()}
                          </Menu.Item>
                        </OverflowMenu>
                      </Table.Td>
                    )}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </DataTable>

          {selected && (
            <Inspector role="region" aria-label={m.roster_selected_player()}>
              <InspectorLabel>{m.roster_selected_player()}</InspectorLabel>
              <div className={styles.inspectHead}>
                <span className={styles.avatar} aria-hidden="true">
                  {selected.displayName.charAt(0)}
                </span>
                <div>
                  <div className={styles.inspectName}>{selected.displayName}</div>
                  <div className={styles.inspectMeta}>
                    {selected.role ? ROLE_LABELS[selected.role] : m.roster_role_unassigned_meta()} ·{' '}
                    {selected.account
                      ? `${selected.account.gameName}#${selected.account.tagLine}`
                      : m.roster_no_account()}
                  </div>
                </div>
              </div>

              <InspectorBlock>
                <InspectorLabel>{m.roster_ranks()}</InspectorLabel>
                {hasRank ? (
                  <div className={styles.rankCols}>
                    {QUEUES.map((queue) => {
                      const rank = selected.account?.ranks?.[queue]
                      const lp = rank ? rankLpText(rank) : null
                      return (
                        <div className={styles.rankCol} key={queue}>
                          <span className={styles.rankQueue}>{QUEUE_SHORT_LABELS[queue]}</span>
                          {rank ? (
                            <span className={styles.rankValue}>
                              <RankEmblem tier={rank.tier} size={80} />
                              <span className={`${styles.mono} ${styles.rankName}`}>
                                {rankLabel(rank)}
                              </span>
                              {lp ? <span className={styles.rankLp}>{lp}</span> : null}
                            </span>
                          ) : (
                            <span className={styles.rankEmpty}>{m.roster_no_rank_in_queue()}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <span className={styles.mono}>
                    {selected.account ? m.roster_unranked() : '—'}
                  </span>
                )}
              </InspectorBlock>

              <InspectorBlock>
                <InspectorLabel>{m.roster_team_note()}</InspectorLabel>
                <p className={styles.note}>{selected.note ?? '—'}</p>
              </InspectorBlock>

              <InspectorBlock>
                <InspectorLabel>{m.roster_marks()}</InspectorLabel>
                {selected.account ? (
                  <Group gap={4} wrap="wrap">
                    {selected.account.isMain ? <MainTag /> : null}
                    <UnverifiedTag verifiedAt={selected.account.verifiedAt} />
                    <UnreadableTag unreadable={selected.account.unreadable} />
                  </Group>
                ) : (
                  <Text size="sm" c="dimmed">
                    {m.roster_no_account_on_team()}
                  </Text>
                )}
              </InspectorBlock>
            </Inspector>
          )}
        </div>
      )}

      <Modal opened={adding} onClose={() => setModal(null)} title={m.roster_add_member_title()}>
        <Stack>
          <Select
            label={m.roster_member()}
            description={m.roster_member_hint()}
            data={pickable}
            value={draft.userId}
            onChange={pickMember}
            searchable
            nothingFoundMessage={m.roster_nothing_found()}
          />
          <Select
            label={m.roster_account_for_team()}
            description={m.roster_account_hint_add()}
            data={accountOptions(draft.userId)}
            value={draft.accountId}
            onChange={(accountId) => patchDraft({ accountId })}
            clearable
            placeholder={
              draft.userId ? m.roster_account_placeholder() : m.roster_pick_member_first()
            }
            disabled={!draft.userId}
          />
          <Select
            label={m.roster_role_override()}
            description={m.roster_role_hint_add()}
            data={roleData}
            value={draft.roleOverride}
            onChange={(value) => patchDraft({ roleOverride: value as Role | null })}
            clearable
          />
          <TextInput
            label={m.roster_col_note()}
            placeholder={m.roster_note_placeholder()}
            value={draft.note}
            onChange={(event) => patchDraft({ note: event.currentTarget.value })}
          />
          <Group justify="flex-end">
            <Button onClick={submitAdd} disabled={!draft.userId} loading={add.isPending}>
              {m.roster_add()}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={editing !== null}
        onClose={() => setModal(null)}
        title={m.roster_edit_entry_title()}
      >
        <Stack>
          <Select
            label={m.roster_account_for_team()}
            description={m.roster_account_hint_edit()}
            data={accountOptions(editing?.userId ?? null)}
            value={draft.accountId}
            onChange={(accountId) => patchDraft({ accountId })}
            clearable
            placeholder={m.roster_account_placeholder()}
          />
          <Select
            label={m.roster_role_override()}
            description={m.roster_role_hint_edit()}
            data={roleData}
            value={draft.roleOverride}
            onChange={(value) => patchDraft({ roleOverride: value as Role | null })}
            clearable
          />
          <TextInput
            label={m.roster_col_note()}
            value={draft.note}
            onChange={(event) => patchDraft({ note: event.currentTarget.value })}
          />
          <Switch
            label={m.roster_on_roster()}
            checked={draft.isActive}
            onChange={(event) => patchDraft({ isActive: event.currentTarget.checked })}
          />
          <Group justify="flex-end">
            <Button onClick={submitEdit} loading={update.isPending}>
              {m.roster_save()}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={confirming !== null}
        onClose={() => setModal(null)}
        title={m.roster_remove_confirm_title()}
      >
        <Stack>
          <Text size="sm">
            {m.roster_remove_confirm_body({ name: confirming?.displayName ?? '' })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setModal(null)}>
              {m.roster_cancel()}
            </Button>
            <Button color="red" onClick={confirmRemove} loading={remove.isPending}>
              {m.roster_remove_from_roster()}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  )
}
