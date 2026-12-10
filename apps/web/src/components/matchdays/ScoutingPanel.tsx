import { ROLES, type Role } from '@lol/shared'
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Textarea,
} from '@mantine/core'
import { useState } from 'react'
import { useImportEnemyPlayers, useUpdateEnemyPlayer } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { applyEnemyChange, parseImportInput } from '../../lib/matchdays/scouting.ts'

interface EnemyPlayerRow {
  id: string
  position: Role | null
  kind: 'player' | 'sub' | 'coach'
  gameName: string | null
  tagLine: string | null
  ignored: boolean
}

/**
 * The enemy side of a matchday (matchdays.md §5, §6): paste one link, then assign the five roles.
 *
 * The paste is a **draft, never a commit** (§5.3): the shared parser runs here, the warnings are
 * shown, and nothing is written until a member confirms. Re-pasting is safe on purpose — an account
 * that vanished is hidden, never deleted, so a manually assigned role survives the opponent fixing a
 * typo in their own list.
 *
 * Roles are a human decision (§6): a Riot ID does not say who plays mid. The rule that a coach has no
 * position and that a position makes a coach a sub lives in `applyEnemyChange`, unit tested.
 */
export function ScoutingPanel({
  slug,
  matchId,
  players,
  opponentNote,
}: {
  slug: string
  matchId: string
  players: EnemyPlayerRow[]
  opponentNote: string | null
}) {
  const importPlayers = useImportEnemyPlayers(slug, matchId)
  const updateEnemy = useUpdateEnemyPlayer(slug, matchId)
  const [text, setText] = useState('')

  const trimmed = text.trim()
  // the preview is live: parsing is pure and cheap, and §5.3 wants the list visible before a write
  const preview = trimmed === '' ? null : parseImportInput(trimmed)
  const previewAccounts = preview !== null && 'accounts' in preview ? preview.accounts : []
  const previewWarnings = preview !== null && 'accounts' in preview ? preview.warnings : []
  const previewError = preview !== null && 'error' in preview ? preview.error : null

  const submit = () => {
    const body = /^https?:\/\//i.test(trimmed) ? { multisearchUrl: trimmed } : { accounts: trimmed }
    importPlayers.mutate(body, { onSuccess: () => setText('') })
  }

  const change = (player: EnemyPlayerRow, patch: Parameters<typeof applyEnemyChange>[1]) => {
    const { patch: minimal } = applyEnemyChange(
      { position: player.position, kind: player.kind, ignored: player.ignored },
      patch,
    )
    // an empty patch is a no-op tap: no request
    if (Object.keys(minimal).length === 0) return
    updateEnemy.mutate({ playerId: player.id, body: minimal })
  }

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Text fw={600}>Gegner</Text>

        {/* fixed rows, not `autosize`: the autosize hook needs `document.fonts`, which a test DOM
            does not have, and a paste box gains nothing from growing */}
        <Textarea
          size="xs"
          minRows={3}
          placeholder="op.gg Multisearch-Link oder Name#TAG je Zeile"
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
        />

        {previewError !== null ? (
          <Text size="xs" c="red">
            {previewError}
          </Text>
        ) : null}

        {preview !== null && 'accounts' in preview ? (
          <Stack gap={4}>
            <Group gap={4} wrap="wrap">
              {previewAccounts.map((account) => (
                <Badge key={`${account.gameName}#${account.tagLine}`} size="xs" variant="light">
                  {account.gameName}#{account.tagLine}
                </Badge>
              ))}
            </Group>
            {/* warnings, never a silent repair (§5.2) */}
            {previewWarnings.map((warning) => (
              <Text key={warning} size="xs" c="orange">
                {warning}
              </Text>
            ))}
          </Stack>
        ) : null}

        <Group gap="xs">
          <Button
            size="xs"
            disabled={previewAccounts.length === 0 || importPlayers.isPending}
            loading={importPlayers.isPending}
            onClick={submit}
          >
            Importieren ({previewAccounts.length})
          </Button>
          {trimmed !== '' ? (
            <Button size="xs" variant="subtle" onClick={() => setText('')}>
              Leeren
            </Button>
          ) : null}
        </Group>

        {importPlayers.isError ? (
          <Text size="xs" c="red">
            {messageOf(importPlayers.error)}
          </Text>
        ) : null}
        {importPlayers.isSuccess ? (
          <Alert color="teal" variant="light" p="xs">
            <Text size="xs">
              {importPlayers.data.added} neu · {importPlayers.data.kept} bekannt ·{' '}
              {importPlayers.data.ignored} ausgeblendet
            </Text>
          </Alert>
        ) : null}

        {players.length === 0 ? (
          <Text size="sm" c="dimmed">
            Noch keine Spieler erfasst.
          </Text>
        ) : (
          <Table>
            <Table.Tbody>
              {players.map((player) => (
                <Table.Tr key={player.id} style={player.ignored ? { opacity: 0.5 } : undefined}>
                  <Table.Td>
                    <Stack gap={4}>
                      <Text size="sm">
                        {player.gameName === null
                          ? 'Coach'
                          : `${player.gameName}#${player.tagLine}`}
                      </Text>
                      <SegmentedControl
                        size="xs"
                        fullWidth
                        value={player.position ?? 'none'}
                        onChange={(value) =>
                          change(player, { position: value === 'none' ? null : (value as Role) })
                        }
                        data={[
                          { value: 'none', label: '–' },
                          ...ROLES.map((role) => ({ value: role, label: role })),
                        ]}
                      />
                      <Group gap={8} wrap="wrap">
                        <SegmentedControl
                          size="xs"
                          value={player.kind}
                          onChange={(value) =>
                            change(player, { kind: value as 'player' | 'sub' | 'coach' })
                          }
                          data={[
                            { value: 'player', label: 'Spieler' },
                            { value: 'sub', label: 'Sub' },
                            { value: 'coach', label: 'Coach' },
                          ]}
                        />
                        <Checkbox
                          size="xs"
                          label="ausblenden"
                          checked={player.ignored}
                          onChange={(event) =>
                            change(player, { ignored: event.currentTarget.checked })
                          }
                        />
                      </Group>
                    </Stack>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}

        {opponentNote ? (
          <Stack gap={0}>
            <Text size="xs" fw={600}>
              Zum Gegner
            </Text>
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {opponentNote}
            </Text>
          </Stack>
        ) : null}
      </Stack>
    </Paper>
  )
}
