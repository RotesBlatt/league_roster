import { Button, Group, Stack, Text, TextInput } from '@mantine/core'
import { m } from '@paraglide/messages.js'
import { useState } from 'react'
import { useCreateMatchday, useOpponentSuggestions } from '../../api/hooks.ts'
import { messageOf } from '../../api/result.ts'
import {
  BEST_OF_CHOICES,
  emptyMatchdayDraft,
  formErrors,
  isSubmittable,
  type MatchdayDraft,
  timeError,
  toBody,
  typeChoices,
} from '../../lib/matchdays/matchday-form.ts'
import { Combobox } from '../ui/Combobox.tsx'
import { DatePicker } from '../ui/DatePicker.tsx'
import { Select } from '../ui/Select.tsx'
import { TimePicker } from '../ui/TimePicker.tsx'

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
  // the time field's typed text is unparseable: the draft keeps the last valid time, the error
  // shows, and submit stays blocked until the text is fixed
  const [timeInvalid, setTimeInvalid] = useState(false)
  // the suggestion query runs while the opponent list is open; focus asks for the recent list
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)

  const form = draft ?? emptyMatchdayDraft(today)
  const suggestions = useOpponentSuggestions(slug, form.opponentName, suggestionsOpen)
  const opponentOptions = (suggestions.data?.opponents ?? []).map((opponent) => ({
    value: opponent.name,
    label: opponent.name,
  }))
  const errors = [...(touched ? formErrors(form) : []), ...(timeInvalid ? [timeError()] : [])]
  const update = (patch: Partial<MatchdayDraft>) => {
    setTouched(true)
    setDraft({ ...form, ...patch })
  }

  return (
    <Stack gap="sm">
      <Group grow align="flex-end" wrap="wrap">
        <Combobox
          label={m.matchday_form_opponent()}
          placeholder={m.matchday_form_opponent_placeholder()}
          value={form.opponentName}
          options={opponentOptions}
          onOpenChange={setSuggestionsOpen}
          onChange={(value) => update({ opponentName: value })}
        />
        <Select
          label={m.matchday_form_league()}
          options={typeChoices()}
          value={form.type}
          onChange={(value) => update({ type: value })}
        />
        {form.type === 'other' ? (
          <TextInput
            label={m.matchday_form_type_label()}
            placeholder={m.matchday_form_type_placeholder()}
            value={form.typeLabel}
            onChange={(event) => update({ typeLabel: event.currentTarget.value })}
          />
        ) : null}
      </Group>

      <Group grow align="flex-end" wrap="wrap">
        <DatePicker
          label={m.matchday_form_date()}
          value={form.playDate === '' ? null : form.playDate}
          onChange={(value) => update({ playDate: value ?? '' })}
        />
        <TimePicker
          label={m.matchday_form_start_time()}
          value={form.startTime === '' ? null : form.startTime}
          onChange={(value) => update({ startTime: value ?? '' })}
          onInvalidChange={setTimeInvalid}
        />
        <Select
          label={m.matchday_form_series()}
          options={BEST_OF_CHOICES.map((value) => ({ value, label: `Bo${value}` }))}
          value={form.bestOf}
          onChange={(value) => update({ bestOf: value })}
        />
      </Group>

      {/* §19 #8: the link is the one thing typed before the game — one paste here instead of a
          second one in the import box after the fact. Optional; a filled one must parse. */}
      <TextInput
        label={m.matchday_form_multisearch()}
        placeholder={m.matchday_form_multisearch_placeholder()}
        value={form.multisearchUrl}
        onChange={(event) => update({ multisearchUrl: event.currentTarget.value })}
      />

      <Group justify="space-between" align="center" wrap="wrap">
        <Text size="xs" c={errors.length > 0 ? 'red' : 'dimmed'}>
          {errors.length > 0 ? errors.join(' ') : m.matchday_form_hint()}
        </Text>
        <Button
          disabled={!isSubmittable(form) || timeInvalid || create.isPending}
          loading={create.isPending}
          onClick={() =>
            create.mutate(toBody(form), {
              onSuccess: () => {
                setDraft(null)
                setTimeInvalid(false)
                onDone?.()
              },
            })
          }
        >
          {m.matchday_form_create()}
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
