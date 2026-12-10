import { buildEnemyProfileLinks, ROLE_LABELS, ROLES, type Role } from '@lol/shared'
import { Anchor, Checkbox, NativeSelect, Table, Text } from '@mantine/core'
import { applyEnemyChange, type EnemyState } from '../../lib/matchdays/scouting.ts'

export interface EnemyPlayerRow extends EnemyState {
  id: string
  gameName: string | null
  tagLine: string | null
}

/**
 * The enemy roster as a table (matchdays.md §6, §8.1): **role, account, profile, kind** — the shape
 * the spreadsheet used, because it is scanned rather than read.
 *
 * Two things it does that a list of cards does not:
 *
 * - every account carries its **own op.gg and deeplol links**, built from the team's platform (the
 *   only honest region we have — see `teamPlatform`), so scouting is one click per player;
 * - the role and kind controls are **native selects**: compact in a table cell, keyboard-usable, and
 *   they survive a form test, which a Mantine `Select` combobox does not.
 *
 * The rule that a coach has no position lives in `applyEnemyChange`; this component only forwards the
 * minimal patch it produces, so a no-op change sends no request.
 */
export function EnemyTable({
  players,
  platform,
  onChange,
}: {
  players: EnemyPlayerRow[]
  platform: string
  onChange: (playerId: string, change: Partial<EnemyState>) => void
}) {
  const change = (player: EnemyPlayerRow, patch: Partial<EnemyState>) => {
    const { patch: minimal } = applyEnemyChange(
      { position: player.position, kind: player.kind, ignored: player.ignored },
      patch,
    )
    if (Object.keys(minimal).length === 0) return
    onChange(player.id, minimal)
  }

  return (
    <Table verticalSpacing="xs" horizontalSpacing="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th w={130}>Rolle</Table.Th>
          <Table.Th>Account</Table.Th>
          <Table.Th w={140}>Profile</Table.Th>
          <Table.Th w={110}>Art</Table.Th>
          <Table.Th w={40} />
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {players.map((player) => {
          const links = buildEnemyProfileLinks({
            platform,
            gameName: player.gameName,
            tagLine: player.tagLine,
          })

          return (
            <Table.Tr key={player.id} style={player.ignored ? { opacity: 0.5 } : undefined}>
              <Table.Td>
                <NativeSelect
                  size="xs"
                  aria-label="Rolle"
                  value={player.position ?? 'none'}
                  onChange={(event) => {
                    const value = event.currentTarget.value
                    change(player, { position: value === 'none' ? null : (value as Role) })
                  }}
                  data={[
                    { value: 'none', label: '–' },
                    ...ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] })),
                  ]}
                />
              </Table.Td>

              <Table.Td>
                <Text size="sm">
                  {player.gameName === null
                    ? player.kind === 'coach'
                      ? 'Coach'
                      : '—'
                    : `${player.gameName}#${player.tagLine}`}
                </Text>
              </Table.Td>

              <Table.Td>
                {links.opgg === null ? (
                  <Text size="xs" c="dimmed">
                    —
                  </Text>
                ) : (
                  <Text size="xs">
                    <Anchor href={links.opgg} target="_blank" rel="noopener noreferrer">
                      OP.gg
                    </Anchor>
                    {' · '}
                    <Anchor
                      href={links.deeplol ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      DeepLoL
                    </Anchor>
                  </Text>
                )}
              </Table.Td>

              <Table.Td>
                <NativeSelect
                  size="xs"
                  aria-label="Art"
                  value={player.kind}
                  onChange={(event) =>
                    change(player, { kind: event.currentTarget.value as EnemyState['kind'] })
                  }
                  data={[
                    { value: 'player', label: 'Spieler' },
                    { value: 'sub', label: 'Sub' },
                    { value: 'coach', label: 'Coach' },
                  ]}
                />
              </Table.Td>

              <Table.Td>
                <Checkbox
                  size="xs"
                  aria-label="ausblenden"
                  checked={player.ignored}
                  onChange={(event) => change(player, { ignored: event.currentTarget.checked })}
                />
              </Table.Td>
            </Table.Tr>
          )
        })}
      </Table.Tbody>
    </Table>
  )
}
