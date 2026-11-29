import { Button, Group, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useRefreshMatches, useRefreshState } from '../../api/hooks.ts'
import { refreshButtonView } from '../../lib/matches/refresh-view.ts'

/**
 * **Refresh now** and its countdown (match-history.md §4.6, §9).
 *
 * The component holds exactly two pieces of state — "when is it now" and whether the click is in
 * flight — because every *rule* lives in `refresh-view.ts` and every *limit* on the server. A
 * component that computed the countdown itself could not be tested without rendering it, and would
 * disagree with the route the first time somebody edited one and not the other.
 *
 * The ticker only runs while the button is disabled: an idle page must not re-render once a second.
 */
export function RefreshButton({ slug }: { slug: string }) {
  const state = useRefreshState(slug)
  const refresh = useRefreshMatches(slug)
  const [now, setNow] = useState(() => Date.now())

  // `dataUpdatedAt` is when the countdown's clock started; 0 means "never fetched", hence the `||`
  const view = refreshButtonView(state.data, state.dataUpdatedAt || now, now)

  useEffect(() => {
    if (!view.disabled) return

    const id = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(id)
  }, [view.disabled])

  return (
    <Group gap="xs" align="center" wrap="wrap">
      <Button
        size="xs"
        variant="light"
        // the button is a hint; the server refuses with 429 either way (§4.6)
        disabled={view.disabled}
        loading={refresh.isPending}
        onClick={() => {
          // restart the local clock so the countdown does not run from the *previous* click
          setNow(Date.now())
          refresh.mutate()
        }}
      >
        {view.label}
      </Button>
      <Text size="xs" c="dimmed">
        {view.stand}
      </Text>
    </Group>
  )
}
