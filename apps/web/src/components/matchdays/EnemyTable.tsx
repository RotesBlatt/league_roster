import { buildEnemyProfileLinks } from '@lol/shared'
import { Anchor, Table, Text } from '@mantine/core'
import { applyEnemyChange, type EnemyState } from '../../lib/matchdays/scouting.ts'
import { RoleSelect } from '../ui/RoleSelect.tsx'
import { Select } from '../ui/Select.tsx'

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
 * - the role and kind controls are **the console's select**: compact in a table cell, keyboard-usable,
 *   and drawn by the page — the platform's popup ignores the page's colours.
 *
 * The rule that a coach has no position lives in `applyEnemyChange`; this component only forwards the
 * minimal patch it produces, so a no-op change sends no request.
 */
export function EnemyTable({
  players,
  platform,
  onChange,
  disabled = false,
}: {
  players: EnemyPlayerRow[]
  platform: string
  onChange: (playerId: string, change: Partial<EnemyState>) => void
  disabled?: boolean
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
    <Table.ScrollContainer type="native" minWidth={480}>
      <Table verticalSpacing="xs" horizontalSpacing="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={130}>Rolle</Table.Th>
            <Table.Th>Account</Table.Th>
            <Table.Th w={140}>Profile</Table.Th>
            <Table.Th w={110}>Kind</Table.Th>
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
              <Table.Tr key={player.id}>
                <Table.Td>
                  <RoleSelect
                    compact
                    ariaLabel="Rolle"
                    disabled={disabled}
                    value={player.position}
                    onChange={(position) => change(player, { position })}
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
                  <Select
                    ariaLabel="Kind"
                    disabled={disabled}
                    value={player.kind}
                    onChange={(value) => change(player, { kind: value as EnemyState['kind'] })}
                    options={[
                      { value: 'player', label: 'Player' },
                      { value: 'sub', label: 'Sub' },
                      { value: 'coach', label: 'Coach' },
                    ]}
                  />
                </Table.Td>
              </Table.Tr>
            )
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}
