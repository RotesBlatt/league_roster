/**
 * The console time control's rules (matchday-form-ux.md §2): the 24h list in fixed 15-minute
 * steps, and the typed override's parse. The parse is the wall-clock rule the matchday form
 * enforces (`H:MM` or `HH:MM`, hours 0–23, minutes 0–59), so the field never accepts what the
 * form would refuse.
 */

const TIME_PATTERN = /^(\d{1,2}):(\d{2})$/

/** `19:30` → `19:30`; `9:30` → `09:30`; anything that is not a wall clock time → `null`. */
export function parseTime(text: string): string | null {
  const match = TIME_PATTERN.exec(text.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 23) return null
  if (minutes < 0 || minutes > 59) return null
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** The 24h list in fixed 15-minute steps: `00:00` … `23:45`, 96 entries. */
export function timeOptions(): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = []
  for (let minute = 0; minute < 24 * 60; minute += 15) {
    const hours = String(Math.floor(minute / 60)).padStart(2, '0')
    const mins = String(minute % 60).padStart(2, '0')
    const value = `${hours}:${mins}`
    options.push({ value, label: value })
  }
  return options
}
