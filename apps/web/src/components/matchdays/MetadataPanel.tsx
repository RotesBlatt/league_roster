import { canDeleteMatchday, canEditMatchday, type MatchdayStatus } from '@lol/shared'
import { Button, Group, Paper, Stack, Text, TextInput } from '@mantine/core'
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
    <Paper withBorder p="sm">
      <Stack gap="xs">
        {/* one thin strip: title on the left, the three actions on the right */}
        <Group justify="space-between" align="center" wrap="nowrap">
          <Text size="xs" fw={600} tt="uppercase" c="dimmed">
            Notiz & Links
          </Text>
          <Group gap={6} wrap="nowrap">
            {mayDelete ? (
              <Button
                size="compact-xs"
                variant="light"
                onClick={() => update.mutate({ status: archive.next })}
              >
                {archive.label}
              </Button>
            ) : null}
            {mayDelete ? (
              confirmDelete ? (
                <>
                  <Button
                    size="compact-xs"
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
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Abbrechen
                  </Button>
                </>
              ) : (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="red"
                  onClick={() => setConfirmDelete(true)}
                >
                  Löschen
                </Button>
              )
            ) : null}
            <Button
              size="compact-xs"
              disabled={!canEdit || Object.keys(patch).length === 0 || update.isPending}
              loading={update.isPending}
              onClick={() => update.mutate(patch)}
            >
              Speichern
            </Button>
          </Group>
        </Group>

        {/*
         * Two fields, one row: this is a footnote to the day, not a form. The label is an
         * `aria-label` so the row stays one line instead of stacking a caption over each input.
         */}
        <Group gap="xs" align="flex-start" wrap="nowrap">
          <TextInput
            size="xs"
            style={{ flex: 2 }}
            aria-label="Notiz zu diesem Tag"
            placeholder="Notiz zu diesem Tag — z. B. sub toplaner, no comms"
            value={draft.note}
            disabled={!canEdit}
            onChange={(event) => setDraft({ ...draft, note: event.currentTarget.value })}
          />
          <TextInput
            size="xs"
            style={{ flex: 1 }}
            aria-label="Draft-Link"
            placeholder="Draft-Link (drafter.lol)"
            value={draft.draftUrl}
            disabled={!canEdit}
            onChange={(event) => setDraft({ ...draft, draftUrl: event.currentTarget.value })}
          />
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
