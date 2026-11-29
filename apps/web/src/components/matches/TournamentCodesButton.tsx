import { TOURNAMENT_KINDS, type TournamentKind } from '@lol/shared'
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import { useCreateTournament, useDeleteTournamentCode, useTournaments } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import {
  codeStatus,
  TOURNAMENT_KIND_LABELS,
  validateTournamentDraft,
} from '../../lib/matches/tournament-form.ts'

/**
 * Tournament codes behind a **button in the page header** (match-history.md §4.7, decided 2026-11-29).
 *
 * It used to sit at the bottom of the stats page. That is the worst place for a control: the page's
 * length is exactly what the user cannot control — champion tables grow — so the entry point drifted
 * out of reach precisely on the teams that have the most games.
 *
 * A modal rather than an inline section for the same reason: opening it must not push the stats
 * around, and the recorded codes belong next to the form that adds them.
 *
 * There is deliberately **no tournament page**: a linked game is an ordinary row of the stats site
 * with a `Tournament` / `Scrim` / `Practice` tag, exactly like a scrim. This dialog is the only
 * surface a code needs. Open to **any member**, like entering a match by hand (§10.14).
 */
export function TournamentCodesButton({ slug }: { slug: string }) {
  const list = useTournaments(slug)
  const create = useCreateTournament(slug)
  const remove = useDeleteTournamentCode(slug)

  const [opened, setOpened] = useState(false)
  const [code, setCode] = useState('')
  const [kind, setKind] = useState<TournamentKind>('tournament')
  const [name, setName] = useState('')
  const [problems, setProblems] = useState<string[]>([])
  // which code is waiting for a second click; a destructive action should not be one stray click
  const [confirming, setConfirming] = useState<string | null>(null)

  const submit = () => {
    const validated = validateTournamentDraft({ code, kind, name })
    if (!validated.ok) return setProblems(validated.problems)

    setProblems([])
    create.mutate(validated.body, {
      // the dialog stays open on success: the new code appearing in the list is the confirmation,
      // and the next thing somebody wants is to read what it says
      onSuccess: () => {
        setCode('')
        setName('')
      },
    })
  }

  const tournaments = list.data?.tournaments ?? []

  return (
    <>
      <Button size="xs" variant="light" onClick={() => setOpened(true)}>
        Codes
      </Button>

      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Tournament codes"
        size="lg"
        centered
      >
        <Text size="xs" c="dimmed" mb="sm">
          Games played on a code appear here with their label — Tournament, Scrim or Practice —
          mixed in with every other game. Removing a code never deletes a game: it keeps its result
          and simply falls back to its own queue.
        </Text>

        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Group align="flex-end" gap="sm" wrap="wrap">
            <TextInput
              label="Code"
              placeholder="EUW1-2b1a-4c3d"
              value={code}
              onChange={(event) => setCode(event.currentTarget.value)}
              w={200}
            />
            <Select
              label="This code is for"
              data={TOURNAMENT_KINDS.map((value) => ({
                value,
                label: TOURNAMENT_KIND_LABELS[value],
              }))}
              value={kind}
              onChange={(value) => setKind((value as TournamentKind | null) ?? 'tournament')}
              allowDeselect={false}
              w={150}
            />
            <TextInput
              label="Name (optional)"
              placeholder="Prime League Woche 3"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              w={200}
            />
            <Button type="submit" loading={create.isPending}>
              Record code
            </Button>
          </Group>
        </form>

        {problems.length > 0 ? (
          <Text size="xs" c="red" mt={6}>
            {problems.join(' · ')}
          </Text>
        ) : null}
        {create.isError ? (
          <Text size="xs" c="red" mt={6}>
            {messageOf(create.error)}
          </Text>
        ) : null}
        {create.isSuccess && !create.data.verified ? (
          // stored, but Riot could not confirm it: our key's limitation, said plainly (§4.7)
          <Text size="xs" c="dimmed" mt={6}>
            Recorded, but Riot could not confirm this code yet — its games will appear once we can
            query it.
          </Text>
        ) : null}

        <Stack gap={8} mt="md">
          {tournaments.length === 0 ? (
            <Text size="xs" c="dimmed">
              No codes yet.
            </Text>
          ) : (
            tournaments.map((tournament) => (
              <Group
                key={tournament.id}
                justify="space-between"
                /*
                 * The block is **two lines** — name plus label, then the code — and the action
                 * belongs to the block. Centring it against the code line is what left the trash
                 * sitting low under the title; centring the group is what a reader expects.
                 */
                align="center"
                wrap="nowrap"
                gap="sm"
              >
                {/* `miw={0}` lets a long code truncate instead of pushing the action out */}
                <Box miw={0}>
                  <Group gap={6} align="baseline">
                    <Title order={5}>{tournament.name}</Title>
                    <Badge size="xs" variant="light">
                      {TOURNAMENT_KIND_LABELS[tournament.kind]}
                    </Badge>
                  </Group>

                  {tournament.codes.map((entry) => (
                    <Text key={entry.code} size="xs" c="dimmed" truncate>
                      {entry.code} — {codeStatus(entry)}
                    </Text>
                  ))}
                </Box>

                <Stack gap={4} align="flex-end">
                  {tournament.codes.map((entry) =>
                    confirming === entry.code ? (
                      // the games are not at risk, and saying so before the click is the whole point
                      <Group key={entry.code} gap={4} wrap="nowrap">
                        <Button
                          size="compact-xs"
                          color="red"
                          loading={remove.isPending}
                          onClick={() =>
                            remove.mutate(entry.code, {
                              onSuccess: () => setConfirming(null),
                            })
                          }
                        >
                          Remove
                        </Button>
                        <Button
                          size="compact-xs"
                          variant="default"
                          onClick={() => setConfirming(null)}
                        >
                          Cancel
                        </Button>
                      </Group>
                    ) : (
                      <Tooltip key={entry.code} label="Remove this code" withArrow>
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          size="sm"
                          aria-label={`Remove ${entry.code}`}
                          onClick={() => setConfirming(entry.code)}
                        >
                          <IconTrash size={14} stroke={1.6} />
                        </ActionIcon>
                      </Tooltip>
                    ),
                  )}
                </Stack>
              </Group>
            ))
          )}
        </Stack>
      </Modal>
    </>
  )
}
