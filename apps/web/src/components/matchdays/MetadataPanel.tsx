import { canDeleteMatchday, canEditMatchday, type MatchdayStatus } from '@lol/shared'
import { Button, Group, Paper, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useDeleteMatchday, useUpdateMatchday } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { archiveAction, metaDraftFromMatchday, metaPatch } from '../../lib/matchdays/metadata.ts'

/**
 * The matchday's own fields (matchdays.md §8.2, §9, §12): this day's note, the drafter link, and the
 * two owned actions — archive and delete.
 *
 * The buttons are decided by the **shared** rule, not by a copy of it: any member edits a live
 * matchday, but archiving and deleting are creator-or-captain, and an archived row is frozen until a
 * captain unlocks it. Rendering a button the server would refuse is the failure this avoids.
 */
export function MetadataPanel({
  slug,
  matchId,
  matchday,
  me,
}: {
  slug: string
  matchId: string
  matchday: {
    status: string
    createdBy: string | null
    note: string | null
    draftUrl: string | null
    multisearchUrl: string | null
  }
  me: { id: string; role: string }
}) {
  const update = useUpdateMatchday(slug, matchId)
  const remove = useDeleteMatchday(slug)
  const navigate = useNavigate()

  const [draft, setDraft] = useState(() => metaDraftFromMatchday(matchday))
  const [confirmDelete, setConfirmDelete] = useState(false)

  const ownership = {
    userId: me.id,
    createdBy: matchday.createdBy,
    isCaptain: me.role === 'captain',
  }
  const canEdit = canEditMatchday({ ...ownership, status: matchday.status as MatchdayStatus })
  const mayDelete = canDeleteMatchday(ownership)

  const patch = metaPatch(draft, matchday)
  const archive = archiveAction(matchday.status)

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Text fw={600}>Notiz & Links</Text>

        <Textarea
          size="xs"
          minRows={2}
          label="Notiz zu diesem Tag"
          description="Nur dieser Tag — was den Gegner dauerhaft betrifft, gehört auf die Gegner-Seite."
          placeholder="sub toplaner, no comms"
          value={draft.note}
          disabled={!canEdit}
          onChange={(event) => setDraft({ ...draft, note: event.currentTarget.value })}
        />
        <TextInput
          size="xs"
          label="Draft-Link (drafter.lol)"
          placeholder="https://drafter.lol/…"
          value={draft.draftUrl}
          disabled={!canEdit}
          onChange={(event) => setDraft({ ...draft, draftUrl: event.currentTarget.value })}
        />
        {matchday.multisearchUrl ? (
          <Text size="xs" c="dimmed">
            Multisearch: {matchday.multisearchUrl}
          </Text>
        ) : null}

        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <Button
              size="xs"
              disabled={!canEdit || Object.keys(patch).length === 0 || update.isPending}
              loading={update.isPending}
              onClick={() => update.mutate(patch)}
            >
              Speichern
            </Button>
            {mayDelete ? (
              <Button
                size="xs"
                variant="light"
                onClick={() => update.mutate({ status: archive.next })}
              >
                {archive.label}
              </Button>
            ) : null}
          </Group>

          {/*
           * Deletion takes the games and the enemy roster with it (cascade), so it is two taps and
           * never a browser dialog — the confirm is part of the page, not of `window`.
           */}
          {mayDelete ? (
            confirmDelete ? (
              <Group gap="xs">
                <Text size="xs" c="red">
                  Spielzeilen und Gegnerliste gehen mit.
                </Text>
                <Button
                  size="xs"
                  color="red"
                  loading={remove.isPending}
                  onClick={() =>
                    remove.mutate(matchId, {
                      onSuccess: () => navigate(`/t/${slug}/matches`),
                    })
                  }
                >
                  Wirklich löschen
                </Button>
                <Button size="xs" variant="subtle" onClick={() => setConfirmDelete(false)}>
                  Abbrechen
                </Button>
              </Group>
            ) : (
              <Button size="xs" variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
                Löschen
              </Button>
            )
          ) : null}
        </Group>

        {!canEdit ? (
          <Text size="xs" c="dimmed">
            Archiviert — ein Captain muss den Matchday erst entsperren.
          </Text>
        ) : null}

        {update.isError ? (
          <Text size="xs" c="red">
            {messageOf(update.error)}
          </Text>
        ) : null}
        {remove.isError ? (
          <Text size="xs" c="red">
            {messageOf(remove.error)}
          </Text>
        ) : null}
      </Stack>
    </Paper>
  )
}
