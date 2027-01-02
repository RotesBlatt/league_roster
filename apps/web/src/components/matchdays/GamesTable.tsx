import type { GameSide } from '@lol/shared'
import { Anchor, Group, SegmentedControl, Table, Text, TextInput } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { useEffect, useState } from 'react'
import {
  draftFromGame,
  type GameDraft,
  type GameLike,
  timestampLabel,
  watchLink,
} from '../../lib/matchdays/game-row.ts'
import { Select } from '../ui/Select.tsx'

/**
 * The series as a table (matchdays.md §1.1, §2.1, §8.3): **Game · W/L · Side · VOD · Note**, the
 * spreadsheet's own columns, because that is how a series is reviewed — down the column, not down a
 * stack of cards.
 *
 * Editing is in place and saves itself: W/L and side are one change each (that is what happens at
 * 23:40 on a phone), the VOD and the note save on blur. Every save sends the **whole row**, so
 * clearing a field really clears it — and the note's first timestamp turns the VOD link into
 * "VOD ab 19:42", one tap to the moment.
 */
export function GamesTable({
  games,
  savingId,
  onSave,
  canEdit = true,
}: {
  games: (GameLike & { id: string; idx: number })[]
  savingId: string | null
  onSave: (gameId: string, draft: GameDraft) => void
  /** an archived matchday is frozen until a captain unlocks it (§12) */
  canEdit?: boolean
}) {
  if (games.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        {m.matchday_games_empty()}
      </Text>
    )
  }

  return (
    <Table.ScrollContainer type="native" minWidth={640}>
      <Table verticalSpacing="xs" horizontalSpacing="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={96}>{m.matchday_games_col_game()}</Table.Th>
            <Table.Th w={72}>{m.matchday_games_col_wl()}</Table.Th>
            <Table.Th w={96}>{m.matchday_games_col_side()}</Table.Th>
            <Table.Th w={260}>{m.matchday_games_col_vod()}</Table.Th>
            <Table.Th>{m.matchday_games_col_note()}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {games.map((game) => (
            <GameTableRow
              key={game.id}
              game={game}
              saving={savingId === game.id}
              canEdit={canEdit}
              onSave={(draft) => onSave(game.id, draft)}
            />
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

function GameTableRow({
  game,
  saving,
  canEdit,
  onSave,
}: {
  game: GameLike & { id: string; idx: number }
  saving: boolean
  canEdit: boolean
  onSave: (draft: GameDraft) => void
}) {
  const [draft, setDraft] = useState<GameDraft>(() => draftFromGame(game))

  // destructured first so the effect captures exactly these values: it re-adopts the server's row
  // when a save comes back, and must not re-run merely because the parent re-rendered
  const { result, side, vodUrl, vodNote } = game
  useEffect(() => {
    setDraft(draftFromGame({ result, side, vodUrl, vodNote }))
  }, [result, side, vodUrl, vodNote])

  const update = (patch: Partial<GameDraft>) => setDraft((current) => ({ ...current, ...patch }))

  const jump = watchLink({ vodUrl, vodNote })
  const label = timestampLabel(vodNote)

  return (
    <Table.Tr>
      <Table.Td style={{ whiteSpace: 'nowrap' }}>
        <Text size="sm" fw={600}>
          {m.matchday_games_row({ idx: game.idx })}
          {saving ? (
            <Text span size="xs" c="dimmed" ml={6}>
              •
            </Text>
          ) : null}
        </Text>
      </Table.Td>

      <Table.Td>
        {/* B5: a select in a 72px cell clipped its own value; three tappable letters fit, and one
            tap is the whole change — what happens at 23:40 on a phone. */}
        <SegmentedControl
          size="xs"
          aria-label={m.matchday_games_result_aria()}
          disabled={!canEdit}
          value={draft.result ?? 'none'}
          onChange={(value) => {
            const result = value === 'none' ? null : value
            update({ result })
            onSave({ ...draft, result })
          }}
          data={[
            { value: 'none', label: '–' },
            { value: 'win', label: 'W' },
            { value: 'loss', label: 'L' },
          ]}
        />
      </Table.Td>

      <Table.Td>
        <Select
          ariaLabel={m.matchday_games_side_aria()}
          disabled={!canEdit}
          value={draft.side ?? 'none'}
          onChange={(value) => {
            const side = value === 'none' ? null : (value as GameSide)
            update({ side })
            onSave({ ...draft, side })
          }}
          options={[
            { value: 'none', label: '–' },
            { value: 'blue', label: m.matchday_games_side_blue() },
            { value: 'red', label: m.matchday_games_side_red() },
          ]}
        />
      </Table.Td>

      <Table.Td>
        <Group gap={6} wrap="nowrap">
          <TextInput
            size="xs"
            disabled={!canEdit}
            placeholder={m.matchday_games_vod_placeholder()}
            style={{ flex: 1 }}
            value={draft.vodUrl}
            onChange={(event) => update({ vodUrl: event.currentTarget.value })}
            onBlur={() => onSave(draft)}
          />
          {jump ? (
            <Anchor
              href={jump}
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              style={{ whiteSpace: 'nowrap' }}
            >
              {label === null
                ? m.matchday_games_watch_vod()
                : m.matchday_games_watch_from({ label })}
            </Anchor>
          ) : null}
        </Group>
      </Table.Td>

      <Table.Td>
        <TextInput
          size="xs"
          disabled={!canEdit}
          placeholder={m.matchday_games_note_placeholder()}
          value={draft.vodNote}
          onChange={(event) => update({ vodNote: event.currentTarget.value })}
          onBlur={() => onSave(draft)}
        />
      </Table.Td>
    </Table.Tr>
  )
}
