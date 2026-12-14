import { Button, Group, Select, Stack, Text, TextInput } from '@mantine/core'
import { useState } from 'react'
import { useCreateMatchday } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import {
  BEST_OF_CHOICES,
  emptyMatchdayDraft,
  formErrors,
  isSubmittable,
  type MatchdayDraft,
  TYPE_CHOICES,
  toBody,
} from '../../lib/matchdays/matchday-form.ts'

/**
 * Create a matchday (matchdays.md §1.1, §7, §12). **Any member** — the captain is not the team's
 * scheduler — so the form is one click from the list rather than an admin page.
 *
 * It defaults to the team's today at 19:00, Bo3: the ordinary scrim is zero edits. The game rows are
 * created with it (§4), which is why the hint says results are filled in later rather than pretending
 * this form also records them.
 */
export function NewMatchdayForm({
  slug,
  today,
  onDone,
}: {
  slug: string
  /** the team's today, from the list payload — never the browser's clock (§7) */
  today: string
  onDone?: () => void
}) {
  const create = useCreateMatchday(slug)
  const [draft, setDraft] = useState<MatchdayDraft | null>(null)
  // B7: a fresh form is quiet. Errors only surface once the member has touched a field, so the
  // disabled button — not a wall of red — is the cue for an obviously empty field.
  const [touched, setTouched] = useState(false)

  const form = draft ?? emptyMatchdayDraft(today)
  const errors = touched ? formErrors(form) : []
  const update = (patch: Partial<MatchdayDraft>) => {
    setTouched(true)
    setDraft({ ...form, ...patch })
  }

  return (
    <Stack gap="sm">
      <Group grow align="flex-end" wrap="wrap">
        <TextInput
          label="Gegner"
          placeholder="Anes"
          value={form.opponentName}
          onChange={(event) => update({ opponentName: event.currentTarget.value })}
        />
        <Select
          label="Liga"
          data={TYPE_CHOICES}
          value={form.type}
          onChange={(value) => value && update({ type: value })}
          allowDeselect={false}
        />
        {form.type === 'other' ? (
          <TextInput
            label="Bezeichnung"
            placeholder="Wiesbadener Cup"
            value={form.typeLabel}
            onChange={(event) => update({ typeLabel: event.currentTarget.value })}
          />
        ) : null}
      </Group>

      <Group grow align="flex-end" wrap="wrap">
        <TextInput
          label="Datum"
          type="date"
          value={form.playDate}
          onChange={(event) => update({ playDate: event.currentTarget.value })}
        />
        <TextInput
          label="Uhrzeit"
          type="time"
          value={form.startTime}
          onChange={(event) => update({ startTime: event.currentTarget.value })}
        />
        <Select
          label="Serie"
          data={BEST_OF_CHOICES.map((value) => ({ value, label: `Bo${value}` }))}
          value={form.bestOf}
          onChange={(value) => value && update({ bestOf: value })}
          allowDeselect={false}
        />
      </Group>

      {/* §19 #8: the link is the one thing typed before the game — one paste here instead of a
          second one in the import box after the fact. Optional; a filled one must parse. */}
      <TextInput
        label="OP.gg-Multisearch-Link"
        placeholder="https://op.gg/de/lol/multisearch/euw2?summoners=…"
        value={form.multisearchUrl}
        onChange={(event) => update({ multisearchUrl: event.currentTarget.value })}
      />

      <Group justify="space-between" align="center" wrap="wrap">
        <Text size="xs" c={errors.length > 0 ? 'red' : 'dimmed'}>
          {errors.length > 0
            ? errors.join(' ')
            : 'Die Spielzeilen entstehen mit dem Matchday — Ergebnisse trägst du später ein.'}
        </Text>
        <Button
          disabled={!isSubmittable(form) || create.isPending}
          loading={create.isPending}
          onClick={() =>
            create.mutate(toBody(form), {
              onSuccess: () => {
                setDraft(null)
                onDone?.()
              },
            })
          }
        >
          Anlegen
        </Button>
      </Group>

      {create.isError ? (
        <Text size="sm" c="red">
          {messageOf(create.error)}
        </Text>
      ) : null}
    </Stack>
  )
}
