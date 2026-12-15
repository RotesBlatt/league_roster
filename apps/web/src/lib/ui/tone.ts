/**
 * The one place a tone name becomes a colour (ui-rework.md §4). Call sites say what a thing
 * *means* — primary, gold, info, danger, success, muted, neutral — never which tuple it wears, so
 * 'grape' vs 'violet' vs 'pink' cannot drift per page and a future preset re-maps every tone here.
 */

export const TONES = ['primary', 'gold', 'info', 'danger', 'success', 'muted', 'neutral'] as const

export type Tone = (typeof TONES)[number]

/** Mantine colour paths on the dark scheme; `neutral` is ordinary text, so it gets no colour. */
export const TONE_COLORS = {
  primary: 'brand.4',
  gold: 'gold.4',
  info: 'info.4',
  danger: 'red.4',
  success: 'green.4',
  muted: 'dimmed',
  neutral: undefined,
}
