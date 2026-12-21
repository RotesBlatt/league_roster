import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MantineProvider } from '@mantine/core'
import { render, screen } from '@testing-library/react'
import { Tag } from '../../../src/components/ui/Tag.tsx'

function ui(node: React.ReactNode) {
  return render(<MantineProvider>{node}</MantineProvider>)
}

/**
 * `Tag` replaces the pill vocabulary (ui-rework.md §4): a shape says how a fact sits on the page,
 * a tone says what it means, and an icon never carries meaning alone.
 */
describe('Tag', () => {
  test('defaults to an inline, neutral fact', () => {
    ui(<Tag>TOP</Tag>)

    const tag = screen.getByText('TOP')
    expect(tag.getAttribute('data-shape')).toBe('inline')
    expect(tag.getAttribute('data-tone')).toBe('neutral')
  })

  test('chip and marker are opt-in shapes with their own tone', () => {
    ui(
      <Tag shape="chip" tone="danger">
        disabled
      </Tag>,
    )

    const tag = screen.getByText('disabled')
    expect(tag.getAttribute('data-shape')).toBe('chip')
    expect(tag.getAttribute('data-tone')).toBe('danger')
  })

  test('a decorative icon is hidden from screen readers, the text stays readable', () => {
    ui(
      <Tag icon={<svg data-testid="glyph" />} tone="gold" shape="marker">
        main
      </Tag>,
    )

    const icon = screen.getByTestId('glyph')
    expect(icon.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByText('main')).toBeDefined()
  })
})

const css = readFileSync(
  resolve(import.meta.dir, '../../../src/components/ui/Tag.module.css'),
  'utf8',
)

function rule(selector: string) {
  return css.match(new RegExp(`${selector.replace('.', '\\.')} \\{([^}]*)\\}`))?.[1] ?? ''
}

/**
 * §11.2 typography: tags are micro labels — 10px uppercase with .08em tracking — and chips take
 * the 6px tag radius. The guard reads the stylesheet so the restyle cannot drift back.
 */
describe('Tag typography (ui-rework.md §11.2)', () => {
  test('every tag shape is 10px uppercase with .08em tracking', () => {
    const base = rule('.tag')
    expect(base).toContain('font-size: 10px')
    expect(base).toContain('text-transform: uppercase')
    expect(base).toContain('letter-spacing: 0.08em')
  })

  test('chips use the 6px tag radius and inherit the tag type size', () => {
    const chip = rule('.chip')
    expect(chip).toContain('border-radius: 6px')
    expect(chip).not.toContain('font-size')
  })
})
