import { Badge, Group, SegmentedControl, Stack, Text, TextInput } from '@mantine/core'
import { useEffect, useState } from 'react'
import {
  draftFromGame,
  type GameDraft,
  type GameLike,
  watchLink,
} from '../../lib/matchdays/game-row.ts'

/**
 * One game of the series (matchdays.md §2.1, §8.3): W/L, side, VOD and a free-text timestamp note.
 *
 * It saves itself. The result and the side are one tap each (that is what happens at 23:40), and the
 * text fields save on blur — a PATCH per keystroke would be a request per letter. Every save sends
 * the **whole row**, so clearing a field really clears it.
 */
export function GameRow({
  idx,
  game,
  onSave,
  saving,
}: {
  idx: number
  game: GameLike & { id: string }
  onSave: (gameId: string, draft: GameDraft) => void
  saving: boolean
}) {
  const [draft, setDraft] = useState<GameDraft>(() => draftFromGame(game))

  // Destructured first so the effect captures exactly these values: it must re-adopt the server's
  // row when a save comes back, and must not re-run merely because the parent re-rendered.
  const { id, result, side, vodUrl, vodNote } = game
  useEffect(() => {
    setDraft(draftFromGame({ result, side, vodUrl, vodNote }))
  }, [result, side, vodUrl, vodNote])

  const update = (patch: Partial<GameDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const save = (next: GameDraft) => onSave(id, next)

  const jump = watchLink({ vodUrl, vodNote })
  const jumpsToTimestamp = jump !== null && vodUrl !== null && jump !== vodUrl

  return (
    <Stack gap={6}>
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600} size="sm">
          Spiel {idx}
        </Text>
        {saving ? (
          <Text size="xs" c="dimmed">
            speichert…
          </Text>
        ) : null}
      </Group>

      <Group gap="xs" wrap="wrap">
        <SegmentedControl
          size="xs"
          value={draft.result ?? 'none'}
          onChange={(value) => {
            const result = value === 'none' ? null : value
            update({ result })
            save({ ...draft, result })
          }}
          data={[
            { value: 'none', label: '–' },
            { value: 'win', label: 'S' },
            { value: 'loss', label: 'N' },
          ]}
        />
        <SegmentedControl
          size="xs"
          value={draft.side ?? 'none'}
          onChange={(value) => {
            const side = value === 'none' ? null : value
            update({ side })
            save({ ...draft, side })
          }}
          data={[
            { value: 'none', label: '–' },
            { value: 'blue', label: 'Blau' },
            { value: 'red', label: 'Rot' },
          ]}
        />
      </Group>

      <TextInput
        size="xs"
        placeholder="VOD-Link"
        value={draft.vodUrl}
        onChange={(event) => update({ vodUrl: event.currentTarget.value })}
        onBlur={() => save(draft)}
      />
      <TextInput
        size="xs"
        placeholder="Notiz, z. B. 19:42 first blood"
        value={draft.vodNote}
        onChange={(event) => update({ vodNote: event.currentTarget.value })}
        onBlur={() => save(draft)}
      />

      {jump ? (
        <Group gap={6} align="center">
          <Text
            component="a"
            href={jump}
            target="_blank"
            rel="noopener noreferrer"
            size="xs"
            c="blue"
          >
            {jumpsToTimestamp ? 'VOD ab Notiz öffnen' : 'VOD öffnen'}
          </Text>
          {vodNote ? (
            <Badge size="xs" variant="light">
              {vodNote}
            </Badge>
          ) : null}
        </Group>
      ) : null}
    </Stack>
  )
}
