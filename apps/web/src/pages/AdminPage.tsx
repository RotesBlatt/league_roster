import {
  ActionIcon,
  CopyButton,
  Group,
  Menu,
  NumberInput,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core'

import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { IconCheck, IconCopy, IconDotsVertical, IconPlus } from '@tabler/icons-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Navigate, useParams } from 'react-router'
import { api, unwrap } from '../api/api.ts'
import { useInvites, useMe, useMembers, useMyTeams } from '../api/hooks.ts'
import { InviteList } from '../components/team/InviteList.tsx'
import { MemberList } from '../components/team/MemberList.tsx'
import { TeamSettingsCard } from '../components/team/TeamSettingsCard.tsx'
import { Button } from '../components/ui/Button.tsx'
import { DataTable } from '../components/ui/DataTable.tsx'
import { PageHeader } from '../components/ui/PageHeader.tsx'
import { Panel } from '../components/ui/Panel.tsx'
import { Tag } from '../components/ui/Tag.tsx'
import { INVITE_TONES, inviteState } from '../lib/team/invites.ts'
import type { MemberPatch } from '../lib/team/members.ts'
import { teamRole } from '../lib/team/route.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'
import styles from './AdminPage.module.css'

export function AdminPage() {
  const { slug = '' } = useParams()
  const me = useMe()
  // captaincy is per team and the URL names the team: `me` is the *oldest* membership, so it
  // would hide this page from a captain whose oldest team is a different one
  const teams = useMyTeams()
  const access = teamRole(teams.data, slug)
  const isCaptain = access === 'captain'
  const invites = useInvites(slug, isCaptain)
  const members = useMembers(slug, isCaptain)
  const team = teams.data?.find((row) => row.slug === slug)
  const queryClient = useQueryClient()
  const isMobile = useIsMobile()

  const form = useForm({
    initialValues: { note: '', maxUses: 1, expiresInDays: 7 },
  })

  const createInvite = useMutation({
    mutationFn: (values: typeof form.values) =>
      unwrap(
        api.teams({ slug }).invites.post({
          note: values.note || undefined,
          maxUses: values.maxUses,
          expiresInDays: values.expiresInDays || undefined,
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invites', slug] })
      form.setValues({ note: '', maxUses: 1, expiresInDays: 7 })
      notifications.show({ message: 'Invite created', color: 'brand' })
    },
    onError: (error) => notifications.show({ message: error.message, color: 'red' }),
  })

  const revoke = useMutation({
    mutationFn: (id: string) => unwrap(api.teams({ slug }).invites({ id }).revoke.post()),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['invites', slug] }),
    onError: (error) => notifications.show({ message: error.message, color: 'red' }),
  })

  const updateMember = useMutation({
    mutationFn: ({ id, ...patch }: { id: string } & MemberPatch) =>
      unwrap(api.teams({ slug }).members({ id }).patch(patch)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['members', slug] })
      notifications.show({ message: 'Member updated', color: 'brand' })
    },
    onError: (error) => notifications.show({ message: error.message, color: 'red' }),
  })

  // nothing is decided before the list arrives — answering "denied" here would redirect a
  // captain off their own page on the first render
  if (access === 'loading') return null

  // This URL names a team the list does not have. Redirecting from here is what broke a rename:
  // the new row lands before the URL follows it, so for one render this page was asked about the
  // slug it had just left and sent the captain off to the roster. Ask instead of acting — the
  // navigation that follows the rename resolves it, and a stale link gets an answer either way.
  if (access === 'unavailable') {
    return (
      <Panel className={styles.unavailable}>
        <Title order={3}>This team is not available</Title>
        <Text c="dimmed">
          No team of yours has this address. It may have been renamed — ask a captain for the
          current link.
        </Text>
      </Panel>
    )
  }

  // this team's roster: "/roster" is not a route, so it fell through the catch-all and landed on
  // the *default* team's roster — the same bounce the switcher used to cause
  if (access === 'denied') return <Navigate to={`/t/${slug}/roster`} replace />

  return (
    <Stack gap="lg">
      <PageHeader title="Admin" />

      {/* keyed by id: the form seeds its state once, so another team must not reuse it */}
      {team ? <TeamSettingsCard key={team.id} team={team} /> : null}

      <Panel className={styles.panel}>
        <Stack>
          <h2 className={styles.sectionLabel}>Invites</h2>
          <form onSubmit={form.onSubmit((values) => createInvite.mutate(values))}>
            <Group align="flex-end" wrap="wrap">
              <TextInput
                label="Note"
                placeholder="for Julius"
                flex={1}
                miw={160}
                {...form.getInputProps('note')}
              />
              <NumberInput
                label="Max uses"
                min={1}
                max={100}
                w={110}
                {...form.getInputProps('maxUses')}
              />
              <NumberInput
                label="Expires in (days)"
                min={1}
                max={365}
                w={150}
                {...form.getInputProps('expiresInDays')}
              />
              <Button type="submit" variant="primary" loading={createInvite.isPending}>
                <IconPlus size={16} />
                Create
              </Button>
            </Group>
          </form>

          {isMobile ? (
            <InviteList invites={invites.data ?? []} onRevoke={(id) => revoke.mutate(id)} />
          ) : (
            <DataTable>
              <Table style={{ minWidth: 620 }}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Link</Table.Th>
                    <Table.Th>Note</Table.Th>
                    <Table.Th w={90}>Uses</Table.Th>
                    <Table.Th w={160}>Expires</Table.Th>
                    <Table.Th w={110}>State</Table.Th>
                    <Table.Th w={140} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {(invites.data ?? []).map((invite) => {
                    const state = inviteState(invite)
                    return (
                      <Table.Tr key={invite.id}>
                        <Table.Td>
                          <Text size="sm" ff="monospace">
                            {invite.path}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm" c="dimmed">
                            {invite.note ?? '—'}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm" ff="monospace">
                            {invite.uses}/{invite.maxUses}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm" c="dimmed" ff="monospace">
                            {invite.expiresAt
                              ? new Date(invite.expiresAt).toLocaleDateString()
                              : 'never'}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Tag tone={INVITE_TONES[state]} shape="chip">
                            {state}
                          </Tag>
                        </Table.Td>
                        <Table.Td align="right">
                          <Menu position="bottom-end" width={180} withinPortal>
                            <Menu.Target>
                              <ActionIcon
                                variant="subtle"
                                size="lg"
                                aria-label={`Actions for ${invite.path}`}
                              >
                                <IconDotsVertical size={16} />
                              </ActionIcon>
                            </Menu.Target>
                            <Menu.Dropdown>
                              <CopyButton value={`${window.location.origin}${invite.path}`}>
                                {({ copied, copy }) => (
                                  <Menu.Item
                                    leftSection={
                                      copied ? <IconCheck size={14} /> : <IconCopy size={14} />
                                    }
                                    onClick={copy}
                                  >
                                    {copied ? 'Copied' : 'Copy link'}
                                  </Menu.Item>
                                )}
                              </CopyButton>
                              {state === 'active' && (
                                <Menu.Item color="red" onClick={() => revoke.mutate(invite.id)}>
                                  Revoke
                                </Menu.Item>
                              )}
                            </Menu.Dropdown>
                          </Menu>
                        </Table.Td>
                      </Table.Tr>
                    )
                  })}
                  {(invites.data ?? []).length === 0 && (
                    <Table.Tr>
                      <Table.Td colSpan={6}>
                        <Text c="dimmed" ta="center" py="md">
                          No invites yet.
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </Table>
            </DataTable>
          )}
        </Stack>
      </Panel>

      <Panel className={styles.panel}>
        <Stack>
          <h2 className={styles.sectionLabel}>Members</h2>
          {isMobile ? (
            <MemberList
              members={members.data ?? []}
              meId={me.data?.id}
              onUpdate={(id, patch) => updateMember.mutate({ id, ...patch })}
            />
          ) : (
            <DataTable>
              <Table style={{ minWidth: 640 }}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Name</Table.Th>
                    <Table.Th>Role</Table.Th>
                    <Table.Th>Status</Table.Th>
                    <Table.Th>Joined</Table.Th>
                    <Table.Th w={230} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {(members.data ?? []).map((member) => (
                    <Table.Tr key={member.id}>
                      <Table.Td>
                        <Text size="sm" fw={member.role === 'captain' ? 700 : 400}>
                          {member.name}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {member.email}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {member.role === 'captain' ? (
                          <Tag tone="gold" shape="marker">
                            {member.role}
                          </Tag>
                        ) : (
                          <Tag>{member.role}</Tag>
                        )}
                      </Table.Td>
                      <Table.Td>
                        {member.status === 'disabled' ? (
                          <Tag tone="danger" shape="chip">
                            {member.status}
                          </Tag>
                        ) : (
                          <Tag>{member.status}</Tag>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c="dimmed" ff="monospace">
                          {new Date(member.createdAt).toLocaleDateString()}
                        </Text>
                      </Table.Td>
                      <Table.Td align="right">
                        <Menu position="bottom-end" width={180} withinPortal>
                          <Menu.Target>
                            <ActionIcon
                              variant="subtle"
                              size="lg"
                              aria-label={`Actions for ${member.name}`}
                            >
                              <IconDotsVertical size={16} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {member.status === 'disabled' && (
                              <Menu.Item
                                onClick={() =>
                                  updateMember.mutate({ id: member.id, status: 'active' })
                                }
                              >
                                Re-enable
                              </Menu.Item>
                            )}
                            <Menu.Item
                              onClick={() =>
                                updateMember.mutate({
                                  id: member.id,
                                  role: member.role === 'captain' ? 'member' : 'captain',
                                })
                              }
                            >
                              {member.role === 'captain' ? 'Demote' : 'Make captain'}
                            </Menu.Item>
                            {member.status === 'active' && member.id !== me.data?.id && (
                              <Menu.Item
                                color="red"
                                onClick={() =>
                                  updateMember.mutate({ id: member.id, status: 'disabled' })
                                }
                              >
                                Disable
                              </Menu.Item>
                            )}
                          </Menu.Dropdown>
                        </Menu>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </DataTable>
          )}
        </Stack>
      </Panel>
    </Stack>
  )
}
