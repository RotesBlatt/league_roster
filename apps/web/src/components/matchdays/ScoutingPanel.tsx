import { Alert, Anchor, Button, Group, Paper, Stack, Text, Textarea } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { useState } from 'react'
import { useImportEnemyPlayers, useUpdateEnemyPlayer } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { parseImportInput } from '../../lib/matchdays/scouting.ts'
import { Tag } from '../ui/Tag.tsx'
import { type EnemyPlayerRow, EnemyTable } from './EnemyTable.tsx'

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
  platform,
  opponentNote,
  multisearchUrl,
  teamMultisearchUrl,
  canEdit,
}: {
  slug: string
  matchId: string
  players: EnemyPlayerRow[]
  /** the team's region, for the per-player op.gg/deeplol links (§8.1) */
  platform: string
  opponentNote: string | null
  /** the opponent's link, from the opponent row (§9) — once it exists the paste box collapses */
  multisearchUrl: string | null
  /** our own roster's op.gg multisearch link (§8.1's sibling) */
  teamMultisearchUrl: string | null
  /** an archived matchday is frozen until a captain unlocks it (§12) */
  canEdit: boolean
}) {
  const importPlayers = useImportEnemyPlayers(slug, matchId)
  const updateEnemy = useUpdateEnemyPlayer(slug, matchId)
  const [text, setText] = useState('')
  // a stored link is the normal state: pasting is the exception, not a permanent form
  const [editing, setEditing] = useState(false)
  const showPaste = multisearchUrl === null || editing

  const trimmed = text.trim()
  // the preview is live: parsing is pure and cheap, and §5.3 wants the list visible before a write
  const preview = trimmed === '' ? null : parseImportInput(trimmed)
  const previewAccounts = preview !== null && 'accounts' in preview ? preview.accounts : []
  const previewWarnings = preview !== null && 'accounts' in preview ? preview.warnings : []
  const previewError = preview !== null && 'error' in preview ? preview.error : null

  const submit = () => {
    const body = /^https?:\/\//i.test(trimmed) ? { multisearchUrl: trimmed } : { accounts: trimmed }
    importPlayers.mutate(body, {
      onSuccess: () => {
        setText('')
        setEditing(false)
      },
    })
  }

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Group justify="space-between" align="baseline" wrap="wrap">
          <Text fw={600}>{m.matchday_scouting_opponent()}</Text>
          <Group gap="sm" wrap="wrap">
            {teamMultisearchUrl ? (
              <Anchor href={teamMultisearchUrl} target="_blank" rel="noopener noreferrer" size="xs">
                {m.matchday_scouting_our_multisearch()}
              </Anchor>
            ) : null}
          </Group>
        </Group>

        {/*
         * Once the link is known it stays: it belongs to the opponent (§9), so the panel shows a link
         * and a "change link", not a permanent paste box — and a new matchday against a known team can
         * fill its roster from the stored link in one click.
         */}
        {/*
         * One line, §19 #5: the enemy link, the state and the toggle beside each other — not a
         * second row of its own. The link moved down from the header so the three sit together.
         */}
        {!showPaste && multisearchUrl ? (
          <Group gap="sm" align="center" wrap="wrap">
            <Anchor href={multisearchUrl} target="_blank" rel="noopener noreferrer" size="xs">
              {m.matchday_scouting_opponent_multisearch()}
            </Anchor>
            {players.length === 0 ? (
              <Button
                size="compact-xs"
                variant="light"
                disabled={!canEdit}
                loading={importPlayers.isPending}
                onClick={() => importPlayers.mutate({ multisearchUrl })}
              >
                {m.matchday_scouting_import_from_link()}
              </Button>
            ) : (
              <Text size="xs" c="dimmed">
                {m.matchday_scouting_accounts_imported()}
              </Text>
            )}
            <Button
              size="compact-xs"
              variant="subtle"
              disabled={!canEdit}
              onClick={() => setEditing(true)}
            >
              {m.matchday_scouting_change_link()}
            </Button>
          </Group>
        ) : null}

        {/* fixed rows, not `autosize`: the autosize hook needs `document.fonts`, which a test DOM
            does not have, and a paste box gains nothing from growing */}
        {showPaste ? (
          <Textarea
            size="xs"
            minRows={3}
            disabled={!canEdit}
            placeholder={m.matchday_scouting_paste_placeholder()}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
          />
        ) : null}

        {previewError !== null ? (
          <Text size="xs" c="red">
            {previewError}
          </Text>
        ) : null}

        {preview !== null && 'accounts' in preview ? (
          <Stack gap={4}>
            <Group gap={4} wrap="wrap">
              {previewAccounts.map((account) => (
                <Tag key={`${account.gameName}#${account.tagLine}`}>
                  {account.gameName}#{account.tagLine}
                </Tag>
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

        {showPaste ? (
          <Group gap="xs">
            <Button
              size="xs"
              disabled={!canEdit || previewAccounts.length === 0 || importPlayers.isPending}
              loading={importPlayers.isPending}
              onClick={submit}
            >
              {m.matchday_scouting_import_count({ count: previewAccounts.length })}
            </Button>
            {trimmed !== '' ? (
              <Button size="xs" variant="subtle" disabled={!canEdit} onClick={() => setText('')}>
                {m.matchday_scouting_clear()}
              </Button>
            ) : null}
            {multisearchUrl ? (
              <Button
                size="xs"
                variant="subtle"
                disabled={!canEdit}
                onClick={() => {
                  setEditing(false)
                  setText('')
                }}
              >
                {m.matchday_scouting_cancel()}
              </Button>
            ) : null}
          </Group>
        ) : null}

        {importPlayers.isError ? (
          <Text size="xs" c="red">
            {messageOf(importPlayers.error)}
          </Text>
        ) : null}
        {importPlayers.isSuccess ? (
          <Alert color="teal" variant="light" p="xs">
            <Text size="xs">
              {m.matchday_scouting_import_summary({
                added: importPlayers.data.added,
                kept: importPlayers.data.kept,
                ignored: importPlayers.data.ignored,
              })}
            </Text>
          </Alert>
        ) : null}

        {players.length === 0 ? (
          <Text size="sm" c="dimmed">
            {m.matchday_scouting_no_players()}
          </Text>
        ) : (
          <EnemyTable
            players={players}
            platform={platform}
            disabled={!canEdit}
            onChange={(playerId, patch) => updateEnemy.mutate({ playerId, body: patch })}
          />
        )}

        {opponentNote ? (
          <Stack gap={0}>
            <Text size="xs" fw={600}>
              {m.matchday_scouting_opponent_note()}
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
