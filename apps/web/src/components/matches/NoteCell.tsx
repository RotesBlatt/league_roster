import { MANUAL_NOTE_MAX } from '@lol/shared'
import { ActionIcon, Group, Stack, Text, TextInput, Tooltip } from '@mantine/core'
import { IconPencil } from '@tabler/icons-react'
import { useRef, useState } from 'react'
import { useSetMatchNote } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { noteDraft, noteEdited, noteWrite } from '../../lib/matches/note-draft.ts'

/** The note column's fixed width, on the cell and its header, so adding a note never moves the table. */
export const NOTE_COLUMN_WIDTH = 240

/**
 * The note column of a game log, editable in place (match-history.md §9, §5.5).
 *
 * Click-to-edit rather than an always-on input: the log is dense, and every row showing a text field
 * would read as a form instead of as a record. Enter or blur saves, Escape abandons — the same
 * keyboard rules as every other inline field, and `noteEdited` answers whether there is anything to
 * send, so clicking into a row and leaving it alone costs no request.
 */
export function NoteCell({
  slug,
  matchId,
  note,
}: {
  slug: string
  matchId: string
  note: string | null
}) {
  const save = useSetMatchNote(slug)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  /** One decision per edit: Enter followed by the input's blur must not send twice. */
  const settled = useRef(false)

  const open = () => {
    save.reset()
    settled.current = false
    setDraft(noteDraft(note))
    setEditing(true)
  }

  const close = () => {
    settled.current = true
    setEditing(false)
  }

  const commit = () => {
    if (settled.current) return
    settled.current = true

    if (!noteEdited(note, draft)) {
      setEditing(false)
      return
    }

    save.mutate(
      { matchId, note: noteWrite(draft) },
      {
        onSuccess: () => setEditing(false),
        // keep the input open and the text intact: a failed save must not look like a cancelled one
        onError: () => {
          settled.current = false
        },
      },
    )
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  if (!editing) {
    return (
      <Group gap={4} wrap="nowrap" style={{ width: NOTE_COLUMN_WIDTH, maxWidth: '100%' }}>
        <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
          {note ?? '–'}
        </Text>
        <Tooltip label={note ? 'Edit note' : 'Add note'}>
          <ActionIcon
            size="xs"
            variant="subtle"
            aria-label={note ? 'Edit note' : 'Add note'}
            style={{ flexShrink: 0 }}
            onClick={open}
          >
            <IconPencil size={12} />
          </ActionIcon>
        </Tooltip>
      </Group>
    )
  }

  return (
    <Stack gap={2} style={{ width: NOTE_COLUMN_WIDTH, maxWidth: '100%' }}>
      <TextInput
        size="xs"
        autoFocus
        aria-label="Game note"
        placeholder="Note for this game"
        maxLength={MANUAL_NOTE_MAX}
        value={draft}
        disabled={save.isPending}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      {save.isError ? (
        <Text size="xs" c="red">
          {messageOf(save.error)}
        </Text>
      ) : null}
    </Stack>
  )
}
