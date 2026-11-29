import { Button, Group, Paper, Stack, Text } from '@mantine/core'
import { useBackfillState, useMe, useStartBackfill } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import { backfillPanelView } from '../../lib/matches/backfill-view.ts'

/**
 * **Load past games** (match-history.md §4.5, §9) — the panel a new team's empty table needs.
 *
 * The component holds no rules: every string, the presets and the gating come from
 * `backfill-view.ts`, and every limit comes from the server. That is deliberate — a panel that
 * decided for itself when a run "looks done" would disagree with the route the first time one side
 * was edited.
 *
 * Three buttons rather than a number input: the presets are the rule, and 100 is one Riot page, so
 * offering "any number" would be offering jobs the design does not have (§4.5).
 */
export function BackfillPanel({ slug }: { slug: string }) {
  const me = useMe()
  const state = useBackfillState(slug)
  const start = useStartBackfill(slug)

  const view = backfillPanelView({
    state: state.data?.backfill ?? null,
    isCaptain: me.data?.role === 'captain',
    // `variables` survives the mutation, so the pressed preset is remembered for the whole walk
    startedGames: start.variables ?? null,
    isStarting: start.isPending,
  })

  // a member on a loaded team gets no row: nothing to press and nothing to explain
  if (!view.visible) return null

  return (
    <Paper withBorder p="sm">
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Stack gap={2}>
          <Text size="sm" fw={600}>
            {view.status}
          </Text>
          <Text size="xs" c="dimmed">
            {view.detail}
          </Text>
        </Stack>

        {view.presetsVisible ? (
          <Group gap="xs" wrap="wrap">
            {view.presets.map((games) => (
              <Button
                key={games}
                size="xs"
                variant="light"
                // only the pressed one spins; the rest wait disabled rather than disappearing
                loading={view.loadingGames === games}
                disabled={!view.startable}
                // the server refuses a second run with 409; the panel is a hint, not the rule
                onClick={() => start.mutate(games)}
              >
                Last {games}
              </Button>
            ))}
          </Group>
        ) : null}
      </Group>

      {start.isError ? (
        <Text size="xs" c="red" mt={6}>
          {messageOf(start.error)}
        </Text>
      ) : null}
    </Paper>
  )
}
