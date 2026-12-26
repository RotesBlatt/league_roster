/**
 * The Hextech Console token table (ui-rework.md §11.2) — the single source of truth for colour.
 * `styles/tokens.css` mirrors these values as custom properties (a test pins the two together) and
 * `theme.ts` anchors its Mantine ramps on them. Pure module: hex in, numbers out, no imports.
 */

export const PALETTE = {
  /** page background */
  surface0: '#07080f',
  /** tables, planner card, large containers */
  surface1: '#0b0f1a',
  /** panels, inspector, side cards, match/pool cards */
  surface2: '#0c111d',
  /** metric/raised strip */
  surface3: '#0f1524',
  /** table row lines, internal dividers */
  borderSubtle: 'rgba(120,140,200,0.10)',
  /** card/panel/input outline */
  border: 'rgba(120,140,200,0.14)',
  /** hover/selected outlines */
  borderStrong: 'rgba(120,140,200,0.22)',
  /** primary text */
  text: '#f4f7fd',
  /** table values/secondary */
  textSoft: '#c4d0e4',
  /** labels, crumb, meta */
  textMuted: '#8fa1bd',
  /** table headers, micro labels — never body text */
  textFaint: '#6f7d94',
  /** primary interactive, focus, active bars */
  violet: '#7c3aed',
  /** active/focus end of the violet→magenta identity */
  violetBright: '#c167f2',
  /** gradient end, avatar/cell accents */
  magenta: '#e85bd0',
  pink: '#e07fe8',
  /** primary button + crest identity gradient, dark enough for white text on every stop */
  primaryGradientStart: '#6d28d9',
  primaryGradientMid: '#7e22ce',
  primaryGradientEnd: '#a21caf',
  /** informational/reference, playable window */
  cyan: '#4ee0d4',
  /** main account, captain, accent highlight */
  gold: '#d3b477',
  /** win/complete */
  success: '#69db9a',
  /** delete/loss text */
  danger: '#ff9b9b',
  /** saturated danger accent for low win rates */
  dangerStrong: '#ef4444',
  /** warnings */
  dangerSoft: '#ffb3b3',
  /** Blue side label */
  sideBlue: '#8fb8ff',
  /** Red side label */
  sideRed: '#ff9b9b',
} as const

export type PaletteKey = keyof typeof PALETTE

/** WCAG 2.x relative luminance for an opaque #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * WCAG contrast ratio between two opaque colours, 1 (identical) to 21 (black/white).
 * §11.4: body text ≥ 4.5, large text ≥ 3 — this helper is what keeps that honest.
 */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
