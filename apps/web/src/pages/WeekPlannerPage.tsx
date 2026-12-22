import type { PlannerTemplateDto, PlannerWeekDto } from '@lol/api/schema-types'
import { Button, Group, Loader, NativeSelect, Paper, Stack, Tabs, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  IconArrowBackUp,
  IconCalendarWeek,
  IconChevronLeft,
  IconChevronRight,
} from '@tabler/icons-react'
import { type ReactNode, useState } from 'react'
import { useParams } from 'react-router'
import {
  useMe,
  usePlanner,
  usePlannerTemplate,
  useResetWindow,
  useRoster,
  useSaveWeek,
  useSetNoPractice,
  useSkipWindow,
  useUnlockWeek,
  useWeek,
} from '../api/hooks.ts'
import { GridEditor } from '../components/planner/GridEditor.tsx'
import { PlannerAside } from '../components/planner/PlannerAside.tsx'
import plannerStyles from '../components/planner/PlannerPage.module.css'
import { PlayableGrid } from '../components/planner/PlayableGrid.tsx'
import { RegularSlots } from '../components/planner/RegularSlots.tsx'
// the console button, aliased: Mantine's Button still serves the captain panels until they move
import { Button as ConsoleButton } from '../components/ui/Button.tsx'
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx'
import { StatusPill } from '../components/ui/StatusPill.tsx'
import { Tag } from '../components/ui/Tag.tsx'
import { WeekTabs } from '../components/ui/WeekTabs.tsx'
import { daysFromGrid, gridFromDays } from '../lib/planner/availability-grid.ts'
import {
  currentWeekStart,
  flattenWindows,
  initialDays,
  isoWeekNumber,
  isProvisional,
  playableWindowLabel,
  weekHeading,
  weekRange,
  weekStartsSince,
} from '../lib/planner/planner.ts'
import { usePaintGrid } from '../lib/planner/use-paint-grid.ts'
import { weekdayOf } from '../lib/planner/week-view.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'
import { PAGE_WIDTHS } from '../lib/ui/page-container.ts'

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/**
 * The week planner (availability-planner.md §9).
 *
 * The page paints and lays out; it does not think. Cell ↔ interval mapping, the gesture rules and
 * "which times are playable" live in `availability-grid.ts`, `planner.ts` and `@lol/shared`, all
 * unit-tested without a DOM. What is left here is: which week is open, what the grid holds, and
 * what to send.
 *
 * Writing your own week is the only shared state this page changes, and the API refuses anything
 * else — a captain cannot repaint somebody else's Tuesday.
 */
export function WeekPlannerPage() {
  const { slug = '' } = useParams()
  const me = useMe()
  const planner = usePlanner(slug)
  const template = usePlannerTemplate(slug)
  const roster = useRoster(slug)
  const [selected, setSelected] = useState('0')
  /** Paint, or read: the same week from my side and from the team's. Paint is the default. */
  const [view, setView] = useState<'paint' | 'playable' | 'regular'>('paint')
  /** Set while reading the archive: a past week replaces the live one, it does not stack under it. */
  const [pastWeek, setPastWeek] = useState<string | null>(null)
  /** The day the day view sits on; null until picked, so it opens on the team's today. A session
   * preference: it survives week switches and archive trips, so you keep your place. */
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  /** Below the `md` breakpoint the planner is a day view (ui-rework.md §9.1). */
  const isMobile = useIsMobile()

  const data = planner.data
  const weeks = data?.weeks ?? []
  const week = weeks[Number(selected)] ?? weeks[0]

  const names: Record<string, string> = {}
  for (const entry of roster.data ?? []) names[entry.userId] = entry.displayName

  if (planner.isPending || !data || !week || !template.data) return <Loader size="sm" />

  // the team's idea of "today", from the API — never the browser's, so the mark is the same for
  // everybody in the team even if they are in another timezone
  const currentWeek = currentWeekStart(data.today)
  // the day the day view is on: the picked one, or the team's today until one is picked
  const day = selectedDay ?? weekdayOf(data.today)
  // where the current week sits among the tabs, or -1 when the window has skipped past it
  const currentIndex = weeks.findIndex((entry) => entry.startsOn === currentWeek)
  // as deep as the team's record goes, and no deeper: `historyStart` is the first week with data
  const pastWeeks = weekStartsSince(data.historyStart, data.windowStart).map((startsOn) => ({
    value: startsOn,
    label: weekHeading(startsOn, data.windowStart),
  }))
  // the archive card is shared by every week view; the regular-times view keeps its own picker
  const archiveCard = <ArchiveCard pastWeeks={pastWeeks} pastWeek={pastWeek} onPick={setPastWeek} />

  return (
    <Stack gap="lg" maw={PAGE_WIDTHS.wide} mx="auto" w="100%">
      <Group justify="space-between" align="center">
        <Stack gap={2}>
          <Title order={2}>Week planner</Title>
          {/* the zone is a fact about the grid, not a headline: it sits under the title, quiet */}
          <Text size="xs" c="dimmed">
            {data.timezone}
          </Text>
        </Stack>
        <Group gap="sm">
          <StatusPill tone="info">{playableWindowLabel(week)}</StatusPill>
          <ConsoleButton
            variant="primary"
            disabled={currentIndex < 0}
            onClick={() => {
              // leaving a past week and landing on the current one are the same journey home
              if (pastWeek) setPastWeek(null)
              if (currentIndex >= 0) setSelected(String(currentIndex))
            }}
          >
            <IconCalendarWeek size={15} aria-hidden />
            This week
          </ConsoleButton>
        </Group>
      </Group>

      {/*
        The captain's panel, in the same place for both cases: it moves the live window, or it
        reopens the past week on screen. It is never shown to a member, and never shown to a captain
        when it would control something that is not visible.
      */}
      {me.data?.role === 'captain' &&
        (pastWeek ? (
          <PastWeekControls slug={slug} startsOn={pastWeek} />
        ) : (
          <WindowControls slug={slug} windowStart={data.windowStart} today={data.today} />
        ))}

      {/*
        One row of "what am I looking at": the view switch, the week tabs (or the past-week /
        regular-times substitute) and the archive picker sit together instead of stacking.
      */}
      <Group
        data-testid="planner-controls"
        justify="space-between"
        align="flex-end"
        wrap="wrap"
        gap="sm"
      >
        <Group gap="sm" align="center" wrap="wrap">
          {!pastWeek && (
            <SegmentedControl
              value={view}
              onChange={(value) => {
                const next = value as 'paint' | 'playable' | 'regular'
                setView(next)
                // The team's side is a derived read: my own save (or anybody's answer) may have
                // landed while I was painting, and a cached summary would show the old week until a
                // reload. Asking again is cheap and makes the view switch the refresh.
                if (next === 'playable') void planner.refetch()
              }}
              ariaLabel="Planner view"
              items={[
                { label: 'My availability', value: 'paint' },
                { label: 'Team view', value: 'playable' },
                { label: 'Regular times', value: 'regular' },
              ]}
            />
          )}
          {pastWeek ? (
            <Group gap="xs" align="center">
              <Tag tone="muted" shape="chip">
                past week
              </Tag>
              <Text fw={500}>{weekHeading(pastWeek, data.windowStart)}</Text>
              {/* the way out of history is the point of being in it: filled, not a third ghost */}
              <Button
                size="xs"
                variant="filled"
                leftSection={<IconArrowBackUp size={14} />}
                onClick={() => setPastWeek(null)}
              >
                Back to the live week
              </Button>
            </Group>
          ) : view === 'regular' ? (
            /*
            A standing schedule is not about a week, so "which week" stops being a question — the
            tabs would be two buttons that change nothing on screen.
          */
            <Group gap="xs" align="center">
              <Tag tone="muted" shape="chip">
                every week
              </Tag>
              <Text size="sm" c="dimmed">
                Applies to any week you have not answered yet
              </Text>
            </Group>
          ) : (
            <WeekTabs
              value={selected}
              onChange={setSelected}
              ariaLabel="Planning week"
              items={data.weeks.map((entry, index) => ({
                label: weekHeading(entry.startsOn, data.windowStart),
                value: String(index),
                marker:
                  entry.startsOn === currentWeek ? (
                    <Tag tone="gold" shape="chip">
                      now
                    </Tag>
                  ) : undefined,
              }))}
            />
          )}

          {/*
            The archive lives in the side column for the week views; the regular-times view has no
            side column, so its picker stays in this row.
          */}
          {!pastWeek && view === 'regular' && (
            <NativeSelect
              size="xs"
              w={210}
              label="Past week"
              data={[{ value: '', label: 'Look at a past week' }, ...pastWeeks]}
              value={pastWeek ?? ''}
              onChange={(event) => setPastWeek(event.currentTarget.value || null)}
            />
          )}
        </Group>
      </Group>

      {/*
        A captain may have skipped ahead, so the tab marked "now" can be off-screen. Saying so is
        better than a window that looks current while the calendar has moved on.
      */}
      {!pastWeek &&
        view !== 'regular' &&
        !data.weeks.some((entry) => entry.startsOn === currentWeek) && (
          <Text size="sm" c="dimmed">
            This window starts later than the current week ({weekRange(currentWeek)} · Week{' '}
            {isoWeekNumber(currentWeek)}).
          </Text>
        )}

      {/*
        Below `md` the week is too wide to paint with a thumb, so it becomes a day view: one day at
        a time, the day tabs to jump and prev/next to step. The geometry is `visibleDays`'s — the
        same frame, a different set of columns (ui-rework.md §5.1).
      */}
      {isMobile && !pastWeek && view !== 'regular' && (
        <Group gap="xs" align="center" wrap="nowrap">
          <Button
            variant="subtle"
            size="xs"
            px={6}
            onClick={() => setSelectedDay(Math.max(0, day - 1))}
            disabled={day === 0}
            aria-label="Previous day"
          >
            <IconChevronLeft size={16} />
          </Button>
          <Tabs
            value={String(day)}
            onChange={(value) => {
              // ignore a deselect (null): tapping the day already on screen keeps it, rather than
              // falling through to Monday
              if (value !== null) setSelectedDay(Number(value))
            }}
            style={{ flex: 1, minWidth: 0 }}
          >
            <Tabs.List>
              {DAY_LABELS.map((label, dayIndex) => (
                <Tabs.Tab key={label} value={String(dayIndex)}>
                  {label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs>
          <Button
            variant="subtle"
            size="xs"
            px={6}
            onClick={() => setSelectedDay(Math.min(DAY_LABELS.length - 1, day + 1))}
            disabled={day === DAY_LABELS.length - 1}
            aria-label="Next day"
          >
            <IconChevronRight size={16} />
          </Button>
        </Group>
      )}

      {/*
        Remounted per week and per answer set, so the grid is always the server's version of what
        I said — never a merge of it with what I happened to have painted before a save landed.
      */}
      {pastWeek ? (
        <PastWeekView
          slug={slug}
          startsOn={pastWeek}
          windowStart={data.windowStart}
          meId={me.data?.id ?? ''}
          names={names}
          captain={me.data?.role === 'captain'}
          side={archiveCard}
        />
      ) : (
        <>
          {view === 'paint' && (
            /*
              Keyed by the week only. An answer arriving used to remount the board, which is
              harmless for showing the server's rows but deletes the one-step undo — and after an
              autosave of an unanswered week the answer always arrives. A different week still
              gets a fresh grid; my own save no longer throws away what I could undo.
            */
            <PlannerBoard
              key={week.startsOn}
              slug={slug}
              week={week}
              template={template.data}
              meId={me.data?.id ?? ''}
              names={names}
              days={isMobile ? [day] : undefined}
              side={archiveCard}
            />
          )}
          {view === 'playable' && (
            <PlayableView
              slug={slug}
              week={week}
              names={names}
              captain={me.data?.role === 'captain'}
              days={isMobile ? [day] : undefined}
              side={archiveCard}
            />
          )}
          {/*
            My standing times are about me, not about this Tuesday: a third view rather than a
            section under the grid, because "when am I generally free" is the same kind of question
            as the other two and deserves the same place on the page.
          */}
          {view === 'regular' && <RegularSlots slug={slug} />}
        </>
      )}
    </Stack>
  )
}

/**
 * The archive (§5): weeks that have slid out of the two-week window. Derived from the window,
 * loaded only when picked, and read-only unless a captain opens one for writing.
 */
function ArchiveCard({
  pastWeeks,
  pastWeek,
  onPick,
}: {
  pastWeeks: { value: string; label: string }[]
  pastWeek: string | null
  onPick: (value: string | null) => void
}) {
  return (
    <section className={plannerStyles.sideCard}>
      <div className={plannerStyles.cardLabel}>Archive</div>
      <NativeSelect
        size="xs"
        w={210}
        label="Past week"
        data={[{ value: '', label: 'Look at a past week' }, ...pastWeeks]}
        value={pastWeek ?? ''}
        onChange={(event) => onPick(event.currentTarget.value || null)}
      />
    </section>
  )
}

/**
 * The captain's "no practice" statement about the week on screen (§12.11).
 *
 * It is deliberately not in the window panel: that panel moves *which* weeks are visible for the
 * whole team, while this is a sentence about one week. Nobody but the captain can write it, and
 * everybody can read it — the badge is the read side.
 */
function NoPracticeControl({
  slug,
  week,
  captain,
}: {
  slug: string
  week: PlannerWeekDto
  captain: boolean
}) {
  const setNoPractice = useSetNoPractice(slug)

  if (!week.noPractice && !captain) return null

  return (
    <Group gap="xs" align="center">
      {week.noPractice && (
        <Tag tone="muted" shape="chip">
          No practice this week
        </Tag>
      )}
      {captain && (
        <Button
          size="xs"
          variant="default"
          loading={setNoPractice.isPending}
          onClick={() =>
            setNoPractice.mutate(
              { startsOn: week.startsOn, noPractice: !week.noPractice },
              {
                onError: (error: Error) =>
                  notifications.show({ message: error.message, color: 'orange' }),
              },
            )
          }
        >
          {week.noPractice ? 'Clear no practice' : 'Mark as no practice'}
        </Button>
      )}
    </Group>
  )
}

/**
 * The captain's window moves (availability-planner.md §5).
 *
 * Skip is team state: it moves the window for everyone, and the server — not this component —
 * decides whether a click was allowed. A refusal (the cap, or "already on this week") is shown as
 * the sentence the API sent, because "nothing happened" is not an answer a captain can act on.
 */
function WindowControls({
  slug,
  windowStart,
  today,
}: {
  slug: string
  windowStart: string
  today: string
}) {
  const skip = useSkipWindow(slug)
  const reset = useResetWindow(slug)

  const refuse = (error: Error) => notifications.show({ message: error.message, color: 'orange' })
  const atThisWeek = currentWeekStart(today) === windowStart

  return (
    <Paper withBorder radius="sm" p="xs">
      <Stack gap={4}>
        <Group gap="sm" align="center" wrap="wrap">
          <Tag tone="gold" shape="marker">
            Captain only
          </Tag>
          <Text size="sm" fw={500}>
            Planning {weekRange(windowStart)} · Week {isoWeekNumber(windowStart)}
          </Text>

          <Group gap="xs" ml="auto">
            <Button
              size="xs"
              variant="default"
              leftSection={<IconChevronLeft size={14} />}
              onClick={() => skip.mutate(-1, { onError: refuse })}
              loading={skip.isPending}
            >
              Earlier week
            </Button>
            <Button
              size="xs"
              variant="default"
              rightSection={<IconChevronRight size={14} />}
              onClick={() => skip.mutate(1, { onError: refuse })}
              loading={skip.isPending}
            >
              Later week
            </Button>
            {/* outlined like its siblings: as a subtle button it looked like a caption, not a
                control, and "can I press this?" was a fair question */}
            <Button
              size="xs"
              variant="default"
              onClick={() => reset.mutate(undefined, { onError: refuse })}
              loading={reset.isPending}
              disabled={atThisWeek}
            >
              Back to this week
            </Button>
          </Group>
        </Group>

        <Text size="xs" c="dimmed">
          Moves the two-week view for the whole team. Nothing is deleted — a week that leaves the
          window stays in History.
        </Text>
      </Stack>
    </Paper>
  )
}

/**
 * The captain's says over a past week (§5): reading is open to everyone, writing is not.
 *
 * It sits where the live window controls sit, because it is the same decision in a different tense —
 * "which weeks am I allowed to touch" — and because the alternative was a lone button floating above
 * the week it acts on, with nothing saying who may press it.
 */
function PastWeekControls({ slug, startsOn }: { slug: string; startsOn: string }) {
  const week = useWeek(slug, startsOn)
  const unlock = useUnlockWeek(slug)

  const open = week.data?.unlocked ?? false

  return (
    <Paper withBorder radius="sm" p="xs" role="group" aria-label="Captain controls for a past week">
      <Stack gap={4}>
        <Group gap="sm" align="center" wrap="wrap">
          <Tag tone="gold" shape="marker">
            Captain only
          </Tag>
          <Text size="sm" fw={500}>
            {open ? 'This past week is open for editing' : 'This past week is closed'}
          </Text>

          <Group gap="xs" ml="auto">
            <Button
              size="xs"
              variant="default"
              loading={unlock.isPending}
              onClick={() =>
                unlock.mutate(
                  { startsOn, unlocked: !open },
                  {
                    onError: (error: Error) =>
                      notifications.show({ message: error.message, color: 'orange' }),
                  },
                )
              }
            >
              {open ? 'Close week' : 'Open for editing'}
            </Button>
            {open && (
              <Tag tone="primary" shape="chip">
                open for edits
              </Tag>
            )}
          </Group>
        </Group>

        <Text size="xs" c="dimmed">
          Only a captain can reopen a finished week. Reopening lets every member save changes to it
          again; closing it turns the grid back into something everybody can only read.
        </Text>
      </Stack>
    </Paper>
  )
}

function PlannerBoard({
  slug,
  week,
  template,
  meId,
  names,
  days,
  side,
}: {
  slug: string
  week: PlannerWeekDto
  template: PlannerTemplateDto
  meId: string
  names: Record<string, string>
  /** The day columns to draw; the day view passes one, the week view none. */
  days?: number[]
  /** Extra cards for the side column (the archive). */
  side?: ReactNode
}) {
  const save = useSaveWeek(slug)
  const paint = usePaintGrid(gridFromDays(initialDays(week, template, meId)))

  const answered = week.answered.includes(meId)

  const onSave = () => {
    // the revision the save is about: anything painted while it was in flight stays dirty
    const revision = paint.revision
    save.mutate(
      { startsOn: week.startsOn, days: daysFromGrid(paint.grid) },
      {
        onSuccess: () => {
          paint.markSaved(revision)
          notifications.show({ message: 'Week saved', color: 'green' })
        },
        onError: (error: Error) => notifications.show({ message: error.message, color: 'red' }),
      },
    )
  }

  return (
    <div className={plannerStyles.layout}>
      <div className={plannerStyles.card}>
        <GridEditor
          label="Your availability"
          startsOn={week.startsOn}
          days={days}
          windows={flattenWindows(week)}
          description={
            answered
              ? 'Your week as saved — repaint to change it.'
              : 'Starting from your regular times. Changes save themselves a moment after you stop.'
          }
          grid={paint.grid}
          onBegin={paint.begin}
          onDrag={paint.drag}
          onEnd={paint.end}
          dirty={paint.dirty}
          revision={paint.revision}
          saving={save.isPending}
          onSave={onSave}
        />
        <Group className={plannerStyles.legend}>
          <span className={plannerStyles.legendItem}>
            <span
              className={`${plannerStyles.legendSwatch} ${plannerStyles.legendFree}`}
              aria-hidden="true"
            />
            my availability
          </span>
          <span className={plannerStyles.legendItem}>
            <span
              className={`${plannerStyles.legendSwatch} ${plannerStyles.legendPlayable}`}
              aria-hidden="true"
            />
            playable window
          </span>
          <span className={plannerStyles.legendItem}>
            <span
              className={`${plannerStyles.legendSwatch} ${plannerStyles.legendEmpty}`}
              aria-hidden="true"
            />
            not free
          </span>
        </Group>
      </div>
      <PlannerAside week={week} names={names} autosave>
        {side}
      </PlannerAside>
    </div>
  )
}

/**
 * The team's side of a week: the grid of who is free when, how provisional that is, and the sessions
 * the answers make possible (§6, §9).
 *
 * Shared by the live week's second view and by a read-only past week, because "what was playable
 * then" is the same question as "what is playable now". The ranked list stays: the grid says *when*,
 * the list says *who cannot make it*, and a session is a decision about people.
 */
function PlayableView({
  slug,
  week,
  names,
  captain,
  days,
  side,
}: {
  slug: string
  week: PlannerWeekDto
  names: Record<string, string>
  captain: boolean
  /** The day columns to draw; the day view passes one, the week view none. */
  days?: number[]
  /** Extra cards for the side column (the archive). */
  side?: ReactNode
}) {
  return (
    <Stack gap="sm">
      <Group gap="sm" role="group" aria-label="Week status">
        <Title order={4}>Playable</Title>
        {isProvisional(week) ? (
          <Tag tone="gold" shape="chip">
            provisional
          </Tag>
        ) : (
          <Tag tone="success" shape="chip">
            complete
          </Tag>
        )}
        {/* The week's own statement sits with its completeness: both answer "what is this week?" */}
        <NoPracticeControl slug={slug} week={week} captain={captain} />
      </Group>

      <div className={plannerStyles.layout}>
        <div className={plannerStyles.card}>
          <PlayableGrid week={week} label="Everyone’s availability" days={days} />
        </div>
        <PlannerAside week={week} names={names}>
          {side}
        </PlannerAside>
      </div>
    </Stack>
  )
}

/**
 * One past week (§5): every member may look, the captain may open a finished week for writing.
 *
 * Reading and writing are drawn separately on purpose — visibility is derived from today, so a past
 * week needs no unlocking to be *seen*; `unlockedAt` only decides whether the grid accepts paint.
 * Which week it is, is chosen once, at the top of the page, so the answer appears where the question
 * was asked instead of in a section four scrolls down.
 */
function PastWeekView({
  slug,
  startsOn,
  windowStart,
  meId,
  names,
  captain,
  side,
}: {
  slug: string
  startsOn: string
  windowStart: string
  meId: string
  names: Record<string, string>
  captain: boolean
  /** Extra cards for the side column (the archive). */
  side?: ReactNode
}) {
  const week = useWeek(slug, startsOn)
  const template = usePlannerTemplate(slug)

  const current = week.data
  const open = current?.unlocked ?? false

  if (week.isPending || !current) return <Loader size="xs" />

  return (
    <Stack gap="sm">
      {open && template.data ? (
        <PlannerBoard
          key={`history:${current.startsOn}:${windowStart}`}
          slug={slug}
          week={current}
          template={template.data}
          meId={meId}
          names={names}
          side={side}
        />
      ) : (
        <PlayableView slug={slug} week={current} names={names} captain={captain} side={side} />
      )}
    </Stack>
  )
}
