import { createTheme, type MantineColorsTuple } from '@mantine/core'
import { PALETTE } from './lib/ui/palette.ts'

/**
 * Hextech Console (docs/ideas/frontend/ui-rework.md §11) — the ramps anchor on the pure token
 * table in `lib/ui/palette.ts`, so the Mantine theme, `styles/tokens.css` and the CSS Modules
 * can never drift. Violet→magenta leads identity, gold is the one highlight per screen, hextech
 * cyan carries reference facts, red stays danger. Dark only.
 */

/** Violet at the fill steps, magenta/pink at the light end — one family, not two. */
const brand: MantineColorsTuple = [
  '#ffe8f7',
  '#ffc4ea',
  '#f79bd6',
  '#e07fe8',
  PALETTE.violetBright,
  '#a94cf0',
  PALETTE.violet,
  '#7425c8',
  '#5c1ba1',
  '#3d1269',
]

/** The one highlight: primary CTA edge, "main" marker, captain crown. Never a fill for actions. */
const gold: MantineColorsTuple = [
  '#fdf6e3',
  '#f7e7c0',
  '#eed49b',
  '#dfbf7f',
  PALETTE.gold,
  '#c8aa6e',
  '#b08f4f',
  '#8d6f3a',
  '#664e27',
  '#402f15',
]

/** Hextech cyan: reference and informational facts only — deliberately never interactive. */
const info: MantineColorsTuple = [
  '#e3fffb',
  '#b8faf3',
  '#86f0e6',
  PALETTE.cyan,
  '#20cdbf',
  '#0ac8b9',
  '#06a396',
  '#057d73',
  '#045a53',
  '#023935',
]

/**
 * Violet-tinted neutrals, not flat grey — a neutral grey-black under a violet accent reads as a
 * default theme. dark-7 is the body, dark-6 the raised surface, dark-4 the hairline, dark-2 the
 * dimmed text.
 */
const dark: MantineColorsTuple = [
  '#d6d0ec',
  '#b8b0d4',
  '#8f87ad',
  '#6b6485',
  '#322c4a',
  '#241f36',
  PALETTE.surface2,
  PALETTE.surface0,
  '#08070d',
  '#050408',
]

export const theme = createTheme({
  primaryColor: 'brand',
  // declared once (ui-rework.md §5.1): the shell and container read these; no page invents a px
  breakpoints: { xs: '36em', sm: '48em', md: '62em', lg: '75em', xl: '88em' },
  // in dark Mantine fills from `primaryShade`; step 6 is the violet tuned to carry white text
  primaryShade: 6,
  defaultRadius: 'md',
  cursorType: 'pointer',
  // §11.2: Space Grotesk for UI/body, IBM Plex Mono for numerals/timestamps/codes
  fontFamily:
    '"Space Grotesk Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  fontFamilyMonospace: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  headings: { fontWeight: '700' },
  colors: { brand, gold, info, dark },
  components: {
    // raised surface by default, so every card/paper sits above the violet-black body
    Paper: {
      defaultProps: { bg: 'dark.6' },
    },
    Card: {
      defaultProps: { withBorder: true, bg: 'dark.6' },
    },
    Table: {
      defaultProps: { verticalSpacing: 'xs', highlightOnHover: true },
      // §11.3: uppercase micro headers on the raised surface, 13px soft-body rows
      styles: {
        th: {
          fontSize: 10,
          textTransform: 'uppercase',
          letterSpacing: '0.14em',
          color: PALETTE.textFaint,
          background: PALETTE.surface2,
        },
        td: {
          fontSize: 13,
          color: PALETTE.textSoft,
        },
      },
    },
    // B6: Mantine's default puts the selected option's check icon *before* its label, which
    // pushes that row's text right — the chosen row reads as "tabbed in". On the right, every
    // option's text starts at the same x. The `option` style then undoes Mantine's
    // `[data-reverse]` rule, which would push a right-positioned check to the option's far
    // edge — start-aligned, the marker hugs the text it marks. (Select renders its Combobox
    // with `__staticSelector: "Select"`, so the option styles resolve under this entry.)
    Select: {
      defaultProps: { checkIconPosition: 'right' },
      styles: {
        option: { justifyContent: 'flex-start' },
      },
    },
  },
})
