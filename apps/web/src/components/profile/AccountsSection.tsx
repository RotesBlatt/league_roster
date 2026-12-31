import { DEFAULT_RIOT_PLATFORM, type Platform, RIOT_PLATFORMS } from '@lol/shared'
import { Alert, Group, Select, Stack, Text, TextInput } from '@mantine/core'
import { IconAlertCircle } from '@tabler/icons-react'
import { type SubmitEvent, useState } from 'react'
import {
  useAddRiotAccount,
  useRemoveRiotAccount,
  useRiotAccounts,
  useSwitchMainRiotAccount,
} from '../../api/hooks.ts'
import { PLATFORM_LABELS } from '../../lib/labels.ts'
import {
  accountLabel,
  UNREADABLE_NOTICE,
  unreadableAccounts,
} from '../../lib/profile/account-state.ts'
import { draftAccount } from '../../lib/profile/profile-form.ts'
import { levelLabel } from '../../lib/profile/rank.ts'
import { MainTag, RankTags, ReResolvedTag, UnreadableTag, UnverifiedTag } from '../Tags.tsx'
import { Button } from '../ui/Button.tsx'
import { SectionPanel } from '../ui/SectionPanel.tsx'
import { RankHistoryPanel } from './RankHistoryPanel.tsx'

/**
 * The player's League accounts: list, add, remove, and exactly one main. Shared by `/profile` and
 * `/welcome` together with `ProfileSection`, so the first-run form cannot drift from the one you
 * edit later.
 *
 * Nothing here talks to Riot: an account is a label the player typed in, and "unverified" says so.
 * The deciding lives in `profile-form.ts`.
 *
 * `allowRemovingLast` is the one difference between the two entry points: on `/welcome` a mistyped
 * Riot ID must be deletable (down to zero, then add the right one), while on `/profile` removing
 * the last account would make the profile incomplete and bounce the player straight back to
 * setup — so there it is refused, with the reason shown.
 */
export function AccountsSection({
  allowRemovingLast = false,
  addVariant = 'primary',
}: {
  allowRemovingLast?: boolean
  /** welcome spends its one primary action on Continue, so adding an account there is ghost */
  addVariant?: 'primary' | 'ghost'
} = {}) {
  const accounts = useRiotAccounts()
  const add = useAddRiotAccount()
  const remove = useRemoveRiotAccount()
  const setMain = useSwitchMainRiotAccount()
  const [draft, setDraft] = useState({
    gameName: '',
    tagLine: '',
    platform: DEFAULT_RIOT_PLATFORM as Platform,
  })
  const [error, setError] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const removeBlocked = !allowRemovingLast && (accounts.data?.length ?? 0) <= 1
  const unreadable = unreadableAccounts(accounts.data ?? [])

  function update(patch: Partial<typeof draft>) {
    setDraft({ ...draft, ...patch })
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()

    const result = draftAccount(draft.gameName, draft.tagLine, draft.platform)
    if (!result.ok) {
      setError(result.message)
      return
    }

    setError(null)
    add.mutate(result.body, {
      onSuccess: () => setDraft({ gameName: '', tagLine: '', platform: draft.platform }),
      onError: (caught: Error) => setError(caught.message),
    })
  }

  return (
    <SectionPanel label="League accounts">
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Your Riot IDs, exactly as in the client: name#tag. Mark the one you play real games on as
          main.
        </Text>

        {accounts.data?.length ? (
          <Stack gap="xs">
            {removeBlocked ? (
              <Text size="xs" c="dimmed">
                You need at least one account. Add the new one before removing this one.
              </Text>
            ) : null}
            {accounts.data.map((account) => {
              const expanded = expandedId === account.id
              return (
                <Stack key={account.id} gap="xs">
                  <Group justify="space-between">
                    <Group gap="xs">
                      <Text fw={500}>{`${account.gameName}#${account.tagLine}`}</Text>
                      {account.isMain && <MainTag />}
                      <UnverifiedTag verifiedAt={account.verifiedAt} />
                      <ReResolvedTag reResolvedAt={account.reResolvedAt} />
                      <UnreadableTag unreadable={account.unreadable} />
                      <RankTags ranks={account.ranks} showMasterPlusLp />
                      {levelLabel(account) ? (
                        <Text size="sm" c="dimmed">
                          {levelLabel(account)}
                        </Text>
                      ) : null}
                    </Group>
                    <Group gap="xs">
                      <Button
                        variant="ghost"
                        onClick={() => setExpandedId(expanded ? null : account.id)}
                        aria-expanded={expanded}
                      >
                        {expanded ? 'Hide history' : 'History'}
                      </Button>
                      {!account.isMain && (
                        <Button
                          variant="ghost"
                          onClick={() => setMain.mutate(account.id)}
                          loading={setMain.isPending}
                        >
                          Set main
                        </Button>
                      )}
                      <Button
                        variant="danger"
                        onClick={() => remove.mutate(account.id)}
                        loading={remove.isPending}
                        disabled={removeBlocked}
                      >
                        Remove
                      </Button>
                    </Group>
                  </Group>
                  <RankHistoryPanel accountId={account.id} expanded={expanded} />
                </Stack>
              )
            })}

            {unreadable.length > 0 ? (
              <Alert color="red" icon={<IconAlertCircle size={16} />}>
                <Stack gap={2}>
                  {unreadable.map((account) => (
                    <Text key={account.id} size="sm">
                      {`${accountLabel(account)}: ${UNREADABLE_NOTICE}`}
                    </Text>
                  ))}
                </Stack>
              </Alert>
            ) : null}
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">
            No account yet.
          </Text>
        )}

        <form onSubmit={submit}>
          <Stack gap="sm">
            <Group align="flex-end" gap="sm" wrap="wrap" justify="flex-start">
              <Select
                label="Platform"
                description="Where the account plays — the region is what decides who answers"
                data={RIOT_PLATFORMS.map((platform) => ({
                  value: platform,
                  label: PLATFORM_LABELS[platform],
                }))}
                value={draft.platform}
                onChange={(value) =>
                  update({ platform: (value ?? DEFAULT_RIOT_PLATFORM) as Platform })
                }
                allowDeselect={false}
                searchable
                style={{ width: 240 }}
              />
              <TextInput
                label="Game name"
                placeholder="Hide on bush"
                style={{ flex: '1 1 180px' }}
                value={draft.gameName}
                onChange={(event) => update({ gameName: event.currentTarget.value })}
              />
              {/* the # belongs to the Riot ID, not to either box: nobody has to type it */}
              <Text aria-hidden="true" size="lg" c="dimmed" pb={6}>
                #
              </Text>
              <TextInput
                label="Tag line"
                placeholder="EUW"
                style={{ flex: '1 1 140px' }}
                value={draft.tagLine}
                onChange={(event) => update({ tagLine: event.currentTarget.value })}
              />
              <Button type="submit" variant={addVariant} loading={add.isPending}>
                Add account
              </Button>
            </Group>

            {error ? (
              <Alert color="red" icon={<IconAlertCircle size={16} />}>
                {error}
              </Alert>
            ) : null}
          </Stack>
        </form>
      </Stack>
    </SectionPanel>
  )
}
