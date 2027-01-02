import { useDroppable } from '@dnd-kit/core'
import { rectSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { PoolPersonDto } from '@lol/api/schema-types'
import type { PoolKind, PoolLists } from '@lol/shared'
import { Box, Divider, Group, Stack, Text } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { Fragment, useRef, useState } from 'react'
import { useChampions } from '../../api/hooks.ts'
import { championLabelFor, unknownChampionName } from '../../lib/champions/labels.ts'
import { POOL_KIND_LABELS, ROLE_LABELS } from '../../lib/labels.ts'
import { chipActions } from '../../lib/pools/chip-actions.ts'
import { bandDragId, championDragId, type DragTarget } from '../../lib/pools/drag.ts'
import {
  BAND_GAP,
  MAIN_CHIP_SIZE,
  poolBandChipSize,
  poolBandGroups,
} from '../../lib/pools/pool-bands.ts'
import { poolAgeText, poolPickCount } from '../../lib/pools/pool-view.ts'
import { roleIcon } from '../../lib/ui/role-icons.ts'
import { ChampionIcon } from '../champions/ChampionIcon.tsx'
import { AssetIcon } from '../ui/AssetIcon.tsx'
import { Tag } from '../ui/Tag.tsx'
import { ChampionPicker } from './ChampionPicker.tsx'
import { ChipActions } from './ChipActions.tsx'
import styles from './PoolColumn.module.css'

/**
 * One person's column on the pool page (champion-pools.md §7): header, then the four bands.
 *
 * The bands are **strips of chips in priority order**, not a grid of cells — a three-champion pool
 * and a twelve-champion pool look different, and neither shows dead slots.
 *
 * Two modes, one layout: read-only for everybody else, and the same column for its owner with a `+`
 * per band, right-click actions per chip, and **drag to reorder** (pointer and keyboard). What a
 * drop or an action *means* is decided in `lib/pools` — this file only reports what was grabbed and
 * where it went.
 */

/**
 * A champion in a band: the **icon only**, large enough to recognise.
 *
 * The name is gone on purpose — the icon is the champion here, and the name doubled the width of
 * every chip while the column is a strip, not a table. The name survives as `title`/`aria-label`.
 *
 * Size is the whole point: at 24px a MAIN chip was a colour, and the clipping bug (an `ActionIcon`
 * fixed at 30px wrapping icon+name) made it a sliver. MAIN uses **56px** because it is the
 * important list; at the shell's 1240px column five console columns fit **three icons to a row**
 * (3 × 58 + 2 × 6 = 186px inside ~205px of column, the 58 being the icon plus the chip's 1px
 * border). The secondary bands use half that size (`poolBandChipSize`), matching their lower
 * importance, and the width and the chip size are one decision, not two.
 */
function ChampionChip({
  championId,
  size = MAIN_CHIP_SIZE,
}: {
  championId: number
  size?: number
}) {
  const { data } = useChampions()
  const label = championLabelFor(data?.champions, championId)
  const name = label?.name ?? unknownChampionName(championId)

  return (
    <span title={name} aria-label={name} role="img">
      <ChampionIcon championId={championId} size={size} />
    </span>
  )
}

/**
 * A chip that can be dragged, and whose actions open at the pointer on right click, on a touch
 * tap, or from the keyboard.
 *
 * Left button drags (dnd-kit holds the pointer), right button opens the panel at the pointer, and
 * a touch tap without movement opens it below the chip. The touch path is a tap rather than a
 * separate trigger button, so the chip stays one surface and the drag gesture is unchanged.
 *
 * Keyboard: **Shift+F10** (the platform context-menu convention) opens the same actions anchored to
 * the chip's own box; Enter/Space stay dnd-kit's keyboard drag.
 */
function SortableChip({
  championId,
  kind,
  index,
  lists,
  onChange,
  dropTarget,
}: {
  championId: number
  kind: PoolKind
  index: number
  lists: PoolLists
  onChange: (lists: PoolLists) => void
  /** Where the chip being dragged would land right now, so the target can show it. */
  dropTarget: DragTarget | null
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: championDragId(kind, championId),
  })
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const node = useRef<HTMLDivElement | null>(null)
  const pointerStart = useRef<{ x: number; y: number; pointerType: string } | null>(null)

  // a line *before* this chip: the dragged champion lands at this index, pushing this one right
  const isLandingHere = dropTarget?.kind === kind && dropTarget.championId === championId

  return (
    <Box
      ref={(element) => {
        setNodeRef(element)
        node.current = element
      }}
      pos="relative"
      className={[
        styles.chip,
        isDragging ? styles.dragging : '',
        isLandingHere ? styles.dropBefore : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenuAt({ x: event.clientX, y: event.clientY })
      }}
      onPointerDown={(event) => {
        pointerStart.current = {
          x: event.clientX,
          y: event.clientY,
          pointerType: event.pointerType,
        }
        listeners?.onPointerDown?.(event)
      }}
      onPointerUp={(event) => {
        const start = pointerStart.current
        pointerStart.current = null
        const tapped =
          start &&
          (start.pointerType === 'touch' || start.pointerType === 'pen') &&
          Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 6
        if (!tapped) return
        const box = node.current?.getBoundingClientRect()
        setMenuAt({ x: box?.left ?? 0, y: (box?.bottom ?? 0) + 4 })
      }}
      onPointerCancel={() => {
        pointerStart.current = null
      }}
      onKeyDown={(event) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          const box = node.current?.getBoundingClientRect()
          setMenuAt({ x: box?.left ?? 0, y: (box?.bottom ?? 0) + 4 })
          return
        }
        // every other key still belongs to dnd-kit's keyboard sensor
        listeners?.onKeyDown?.(event)
      }}
    >
      <ChampionChip championId={championId} size={poolBandChipSize(kind)} />

      <ChipActions
        at={menuAt}
        actions={chipActions(lists, kind, championId, index)}
        returnFocus={node.current}
        onClose={() => setMenuAt(null)}
        onApply={(action) => onChange(action.apply())}
      />
    </Box>
  )
}

/** The chips of one band, as a sortable list that is also a drop target when empty. */
function BandChips({ kind, lists, onChange, onPick, dropTarget }: BandProps) {
  const championIds = lists[kind]
  // a band with no chips has nothing sortable, so it has to accept a drop itself
  const { setNodeRef, isOver } = useDroppable({ id: bandDragId(kind) })

  return (
    <Group gap={BAND_GAP} ref={setNodeRef} className={isOver ? styles.bandOver : undefined}>
      <SortableContext
        items={championIds.map((championId) => championDragId(kind, championId))}
        strategy={rectSortingStrategy}
      >
        {championIds.map((championId, index) => (
          <SortableChip
            key={championId}
            championId={championId}
            kind={kind}
            index={index}
            lists={lists}
            onChange={onChange}
            dropTarget={dropTarget}
          />
        ))}
      </SortableContext>

      {onPick ? <ChampionPicker kind={kind} already={championIds} onPick={onPick} /> : null}
    </Group>
  )
}

type BandProps = {
  kind: PoolKind
  lists: PoolLists
  onChange: (lists: PoolLists) => void
  onPick: (championId: number) => void
  dropTarget: DragTarget | null
}

function PoolBand({
  kind,
  lists,
  onChange,
  onPick,
  dropTarget,
}: {
  kind: PoolKind
  lists: PoolLists
  /** Absent means read-only. */
  onChange?: (lists: PoolLists) => void
  /** Absent means read-only too: the `+` and its popover belong to the editor. */
  onPick?: (championId: number) => void
  dropTarget?: DragTarget | null
}) {
  const championIds = lists[kind]

  return (
    <Stack gap={2}>
      <Group justify="space-between" gap={4} wrap="nowrap">
        <span className={styles.bandLabel}>{POOL_KIND_LABELS[kind]}</span>
        {championIds.length > 0 ? (
          <Text size="xs" c="dimmed">
            {championIds.length}
          </Text>
        ) : null}
      </Group>

      {onChange && onPick ? (
        <BandChips
          kind={kind}
          lists={lists}
          onChange={onChange}
          onPick={onPick}
          dropTarget={dropTarget ?? null}
        />
      ) : (
        <Group gap={BAND_GAP}>
          {championIds.length === 0 ? (
            <Text size="xs" c="dimmed">
              —
            </Text>
          ) : null}
          {championIds.map((championId) => (
            <ChampionChip key={championId} championId={championId} size={poolBandChipSize(kind)} />
          ))}
        </Group>
      )}
    </Stack>
  )
}

export function PoolColumn({
  person,
  isMine,
  now,
  lists,
  onChange,
  onPick,
  dropTarget,
}: {
  person: PoolPersonDto
  isMine: boolean
  /** Passed in so every column states its age against the same clock. */
  now: number
  /** The draft while editing; defaults to what the server said. */
  lists?: PoolLists
  /** Both present = this column is editable. The page decides via `canEditPool`. */
  onChange?: (lists: PoolLists) => void
  onPick?: (kind: PoolKind, championId: number) => void
  /** Where the chip being dragged would land. Comes from the page, which owns the one DndContext. */
  dropTarget?: DragTarget | null
}) {
  const age = poolAgeText(person.updatedAt, now)
  const shown = lists ?? person.lists
  const count = poolPickCount(shown)
  const art = person.role ? roleIcon(person.role) : undefined

  // Grouped, not a flat list: the learning band is divided off from the three you can draft with
  // (`poolBandGroups`, so the divider is a tested decision rather than a line in the JSX).
  const bands = poolBandGroups().map((group) => (
    <Fragment key={group.kinds.join(':')}>
      {group.dividedFromAbove ? <Divider /> : null}
      {group.kinds.map((kind) => (
        <PoolBand
          key={kind}
          kind={kind}
          lists={shown}
          dropTarget={dropTarget ?? null}
          {...(onChange ? { onChange } : {})}
          {...(onPick ? { onPick: (championId: number) => onPick(kind, championId) } : {})}
        />
      ))}
    </Fragment>
  ))

  return (
    <div
      className={styles.column}
      style={{ opacity: person.isActive ? 1 : 0.6 }}
      data-pool-column=""
    >
      {/* role glyph + role + name, and the column's own pick count pushed right */}
      <div className={styles.head}>
        {art ? (
          <span className={styles.roleGlyph}>
            <AssetIcon src={art.src} size={14} />
          </span>
        ) : null}
        <span className={styles.roleName}>
          {person.role ? ROLE_LABELS[person.role] : m.pools_unassigned()}
        </span>
        <span className={styles.playerName}>{person.displayName}</span>
        {/* the column that is yours says so; everyone else's is a read */}
        {isMine ? (
          <Tag tone="primary" shape="chip">
            {m.pools_you_tag()}
          </Tag>
        ) : null}
        {/* the number alone is meaningless to assistive tech, so the span carries the label */}
        <span className={styles.count} role="img" aria-label={m.pools_picks_count({ count })}>
          {count}
        </span>
      </div>

      {bands}

      <Text size="xs" c="dimmed">
        {age ?? m.pools_no_pool_yet()}
      </Text>
    </div>
  )
}
