import { Button, Group, Loader, Stack, Text } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import {
  IconArrowBackUp,
  IconCalendarWeek,
  IconChevronLeft,
  IconChevronRight,
} from '@tabler/icons-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { useMe, usePlanner, usePlannerTemplate, useRoster } from '../api/hooks.ts'
import { ArchiveCard } from '../components/planner/ArchiveCard.tsx'
import { CaptainCard } from '../components/planner/CaptainCard.tsx'
import { PastWeekCaptainCard } from '../components/planner/PastWeekCaptainCard.tsx'
import { PastWeekView } from '../components/planner/PastWeekView.tsx'
import { PlannerBoard } from '../components/planner/PlannerBoard.tsx'
import { PlayableView } from '../components/planner/PlayableView.tsx'
import { RegularSlots } from '../components/planner/RegularSlots.tsx'
// the console button, aliased: Mantine's Button still serves the captain card until slice 8
import { Button as ConsoleButton } from '../components/ui/Button.tsx'
import { PageHeader } from '../components/ui/PageHeader.tsx'
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx'
import { Select } from '../components/ui/Select.tsx'
import { StatusPill } from '../components/ui/StatusPill.tsx'
import { Tag } from '../components/ui/Tag.tsx'
import { WeekTabs } from '../components/ui/WeekTabs.tsx'
import { weekdayLabels } from '../lib/i18n/format.ts'
import {
  currentWeekStart,
  isoWeekNumber,
  playableWindowLabel,
  weekHeading,
  weekRange,
  weekStartsSince,
} from '../lib/planner/planner.ts'
import { weekdayOf } from '../lib/planner/week-view.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'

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
  const dayLabels = weekdayLabels()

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
  // the captain's card sits with the week's state: window moves and the no-practice toggle for the
  // live week, the unlock toggle for a past one. Members never see it.
  const isCaptain = me.data?.role === 'captain'
  const captainCard = pastWeek
    ? isCaptain && <PastWeekCaptainCard slug={slug} startsOn={pastWeek} />
    : isCaptain && (
        <CaptainCard slug={slug} week={week} windowStart={data.windowStart} today={data.today} />
      )
  const side = (
    <>
      {captainCard}
      {archiveCard}
    </>
  )

  return (
    <Stack gap="lg" mx="auto" w="100%">
      <PageHeader
        title={m.planner_page_title()}
        meta={data.timezone}
        actions={
          <>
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
              {m.planner_this_week()}
            </ConsoleButton>
          </>
        }
      />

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
              ariaLabel={m.planner_view_aria_label()}
              items={[
                { label: m.planner_view_paint(), value: 'paint' },
                { label: m.planner_view_playable(), value: 'playable' },
                { label: m.planner_view_regular(), value: 'regular' },
              ]}
            />
          )}
          {pastWeek ? (
            <Group gap="xs" align="center">
              <Tag tone="muted" shape="chip">
                {m.planner_past_week_chip()}
              </Tag>
              <Text fw={500}>{weekHeading(pastWeek, data.windowStart)}</Text>
              {/* the way out of history is the point of being in it: filled, not a third ghost */}
              <Button
                size="xs"
                variant="filled"
                leftSection={<IconArrowBackUp size={14} />}
                onClick={() => setPastWeek(null)}
              >
                {m.planner_back_to_live_week()}
              </Button>
            </Group>
          ) : view === 'regular' ? (
            /*
            A standing schedule is not about a week, so "which week" stops being a question — the
            tabs would be two buttons that change nothing on screen.
          */
            <Group gap="xs" align="center">
              <Tag tone="muted" shape="chip">
                {m.planner_every_week_chip()}
              </Tag>
              <Text size="sm" c="dimmed">
                {m.planner_regular_applies_hint()}
              </Text>
            </Group>
          ) : (
            <WeekTabs
              value={selected}
              onChange={setSelected}
              ariaLabel={m.planner_week_tabs_aria_label()}
              items={data.weeks.map((entry, index) => ({
                label: weekHeading(entry.startsOn, data.windowStart),
                value: String(index),
                marker:
                  entry.startsOn === currentWeek ? (
                    <Tag tone="gold" shape="chip">
                      {m.planner_now_tag()}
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
            <Select
              width={210}
              label={m.planner_past_week_select_label()}
              options={[{ value: '', label: m.planner_past_week_option() }, ...pastWeeks]}
              value={pastWeek ?? ''}
              onChange={(value) => setPastWeek(value || null)}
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
            {m.planner_window_later_note({
              range: weekRange(currentWeek),
              week: isoWeekNumber(currentWeek),
            })}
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
            aria-label={m.planner_previous_day_aria()}
          >
            <IconChevronLeft size={16} />
          </Button>
          <div style={{ flex: 1, minWidth: 0, overflowX: 'auto' }}>
            <WeekTabs
              value={String(day)}
              onChange={(value) => setSelectedDay(Number(value))}
              ariaLabel={m.planner_day_aria_label()}
              items={dayLabels.map((label, dayIndex) => ({
                label,
                value: String(dayIndex),
              }))}
            />
          </div>
          <Button
            variant="subtle"
            size="xs"
            px={6}
            onClick={() => setSelectedDay(Math.min(dayLabels.length - 1, day + 1))}
            disabled={day === dayLabels.length - 1}
            aria-label={m.planner_next_day_aria()}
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
          side={side}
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
              side={side}
            />
          )}
          {view === 'playable' && (
            <PlayableView
              week={week}
              names={names}
              days={isMobile ? [day] : undefined}
              side={side}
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
