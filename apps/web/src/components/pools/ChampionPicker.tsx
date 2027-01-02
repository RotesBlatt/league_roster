import type { ChampionLabelDto } from '@lol/api/schema-types'
import type { PoolKind } from '@lol/shared'
import {
  ActionIcon,
  Button,
  Group,
  Popover,
  ScrollArea,
  Stack,
  Text,
  TextInput,
} from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { IconPlus } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { useChampions } from '../../api/hooks.ts'
import { searchChampions } from '../../lib/champions/search.ts'
import { POOL_KIND_LABELS } from '../../lib/labels.ts'
import { ChampionIcon } from '../champions/ChampionIcon.tsx'

/**
 * The "add a champion" picker (champion-pools.md §7) — a **popover list**, not a modal.
 *
 * A modal took the page away and covered the pool it was editing, which is wrong for a control that
 * adds one champion to one band. This sits next to the `+` that opened it, scrolls instead of
 * paging, and is **one column**: the width a list needs, so the icons can be big enough to recognise
 * — a 20px icon in a three-column grid is a colour, not a champion.
 *
 * The search is delegated to `searchChampions`, so punctuation in `Kai'Sa` is not the user's
 * problem. Labels come from the cache by id; nothing here stores a name.
 */
export function ChampionPicker({
  kind,
  already,
  onPick,
}: {
  /** The band this `+` belongs to — the title says so, the page does the rest. */
  kind: PoolKind
  /** Ids already in that list: shown but not clickable, so the cap is never hit by accident. */
  already: readonly number[]
  onPick: (championId: number) => void
}) {
  const { data } = useChampions()
  const [opened, setOpened] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const optionRefs = useRef<Record<number, HTMLButtonElement | null>>({})
  // the whole cache on open: a truncated initial list reads as "the other champions are missing"
  const results = searchChampions(data?.champions, query)
  const selectable = results
    .map((champion, index) => (already.includes(champion.championId) ? -1 : index))
    .filter((index) => index >= 0)

  useEffect(() => {
    if (activeIndex < 0) return
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex])

  const change = (next: boolean) => {
    setOpened(next)
    setActiveIndex(-1)
    // a closed popover must not remember yesterday's search
    if (!next) setQuery('')
  }

  const move = (step: 1 | -1) => {
    if (selectable.length === 0) return
    setActiveIndex((current) => {
      const position = selectable.indexOf(current)
      if (position === -1) {
        return step === 1 ? selectable[0]! : selectable[selectable.length - 1]!
      }
      return selectable[(position + step + selectable.length) % selectable.length]!
    })
  }

  const pick = (champion: ChampionLabelDto) => {
    if (already.includes(champion.championId)) return
    onPick(champion.championId)
    change(false)
  }

  return (
    <Popover
      opened={opened}
      onChange={change}
      position="bottom-start"
      withinPortal
      shadow="md"
      width={260}
      trapFocus
    >
      <Popover.Target>
        <ActionIcon
          variant="light"
          size="sm"
          aria-label={m.pools_add_champion_aria({ kind: POOL_KIND_LABELS[kind] })}
          onClick={() => change(!opened)}
        >
          <IconPlus size={12} />
        </ActionIcon>
      </Popover.Target>

      <Popover.Dropdown p="xs">
        <Stack gap="xs">
          <TextInput
            size="xs"
            placeholder={m.pools_search_placeholder()}
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value)
              setActiveIndex(-1)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                move(1)
                return
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault()
                move(-1)
                return
              }
              if (event.key === 'Enter') {
                const champion = results[activeIndex]
                if (champion && !already.includes(champion.championId)) {
                  event.preventDefault()
                  pick(champion)
                }
              }
            }}
            data-autofocus
          />

          {data === undefined ? (
            <Text size="xs" c="dimmed">
              {m.pools_search_loading()}
            </Text>
          ) : null}

          {data !== undefined && results.length === 0 ? (
            <Text size="xs" c="dimmed">
              {m.pools_search_no_match({ query })}
            </Text>
          ) : null}

          <ScrollArea.Autosize mah={360} type="auto">
            <Stack gap={2}>
              {results.map((champion: ChampionLabelDto, index: number) => {
                const taken = already.includes(champion.championId)
                const active = index === activeIndex
                return (
                  // `h="auto"` is the fix for the clipped icon: a size preset pins the height
                  <Button
                    key={champion.championId}
                    ref={(node) => {
                      optionRefs.current[index] = node
                    }}
                    variant="subtle"
                    color="gray"
                    size="sm"
                    h="auto"
                    py={4}
                    px={4}
                    fullWidth
                    justify="flex-start"
                    disabled={taken}
                    data-active={active ? 'true' : undefined}
                    style={
                      active
                        ? {
                            background: 'color-mix(in srgb, var(--violet) 18%, transparent)',
                            color: 'var(--text)',
                          }
                        : undefined
                    }
                    title={taken ? undefined : champion.name}
                    leftSection={<ChampionIcon championId={champion.championId} size={48} />}
                    onClick={() => pick(champion)}
                  >
                    <Group gap="xs" justify="space-between" wrap="nowrap" w="100%">
                      <span>{champion.name}</span>
                      {taken ? (
                        <Text size="xs" c="dimmed">
                          {m.pools_already_in_list()}
                        </Text>
                      ) : null}
                    </Group>
                  </Button>
                )
              })}
            </Stack>
          </ScrollArea.Autosize>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}
