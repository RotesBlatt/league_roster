import { canEditMatchday, type MatchdayStatus } from '@lol/shared'
import { Group, Paper, Stack, Text, TextInput } from '@mantine/core'
import { m } from '@paraglide/messages.js'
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

  /** §19 #11: no save button — leaving a field with unsaved text stores it right away. */
  const saveOnBlur = () => {
    if (canEdit && Object.keys(patch).length > 0) update.mutate(patch)
  }

  return (
    <Paper withBorder p="sm">
      <Stack gap="xs">
        {/* one thin strip: just the title. There is no save button — a change stores itself when
         * the field loses focus (§19 #11), so there is nothing to submit. */}
        <Text size="xs" fw={600} tt="uppercase" c="dimmed">
          {m.matchday_meta_title()}
        </Text>

        {/*
         * Two fields, one row: this is a footnote to the day, not a form. The label is an
         * `aria-label` so the row stays one line instead of stacking a caption over each input.
         */}
        <Group gap="xs" align="flex-start" wrap="nowrap">
          <TextInput
            size="xs"
            style={{ flex: 2 }}
            aria-label={m.matchday_meta_note_aria()}
            placeholder={m.matchday_meta_note_placeholder()}
            value={draft.note}
            disabled={!canEdit}
            onChange={(event) => setDraft({ ...draft, note: event.currentTarget.value })}
            onBlur={saveOnBlur}
          />
          <TextInput
            size="xs"
            style={{ flex: 1 }}
            aria-label={m.matchday_meta_draft_aria()}
            placeholder={m.matchday_meta_draft_placeholder()}
            value={draft.draftUrl}
            disabled={!canEdit}
            onChange={(event) => setDraft({ ...draft, draftUrl: event.currentTarget.value })}
            onBlur={saveOnBlur}
          />
        </Group>

        {!canEdit ? (
          <Text size="xs" c="dimmed">
            {m.matchday_meta_archived_hint()}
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
