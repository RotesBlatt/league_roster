import { canEditMatchday, type MatchdayStatus } from '@lol/shared'
import { Button, Group, Paper, Stack, Text, TextInput } from '@mantine/core'
import { useState } from 'react'
import { useUpdateMatchday } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { metaDraftFromMatchday, metaPatch } from '../../lib/matchdays/metadata.ts'

/**
 * The matchday's own fields (matchdays.md §8.2, §9, §12): this day's note and the drafter link.
 *
 * Archive and delete are the matchday's actions, not the note's, so they live in the header
 * (§19 #3) — this strip is a footnote to the day, not a toolbar. What stays here is decided by the
 * **shared** rule, not by a copy of it: any member edits a live matchday, and an archived row is
 * frozen until a captain unlocks it.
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

  const [draft, setDraft] = useState(() => metaDraftFromMatchday(matchday))

  const ownership = {
    userId: me.id,
    createdBy: matchday.createdBy,
    isCaptain: me.role === 'captain',
  }
  const canEdit = canEditMatchday({ ...ownership, status: matchday.status as MatchdayStatus })

  const patch = metaPatch(draft, matchday)

  return (
    <Paper withBorder p="sm">
      <Stack gap="xs">
        {/* one thin strip: title on the left, the note's own save on the right */}
        <Group justify="space-between" align="center" wrap="nowrap">
          <Text size="xs" fw={600} tt="uppercase" c="dimmed">
            Notiz & Links
          </Text>
          <Button
            size="compact-xs"
            disabled={!canEdit || Object.keys(patch).length === 0 || update.isPending}
            loading={update.isPending}
            onClick={() => update.mutate(patch)}
          >
            Speichern
          </Button>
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
      </Stack>
    </Paper>
  )
}
