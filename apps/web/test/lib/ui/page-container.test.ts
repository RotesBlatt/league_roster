import { describe, expect, test } from 'bun:test'
import { PAGE_WIDTHS } from '../../../src/lib/ui/page-container.ts'

/**
 * One centred column shared by header and pages (ui-rework.md §5). The width map is pure data,
 * so "what is the default width?" is answerable without rendering anything.
 */
describe('PAGE_WIDTHS', () => {
  test('the two named widths are the only ones a page may ask for', () => {
    expect(Object.keys(PAGE_WIDTHS).sort()).toEqual(['default', 'narrow'])
  })

  test('the default column is 1240px and narrow is prose width', () => {
    expect(PAGE_WIDTHS.narrow).toBe('40rem')
    expect(PAGE_WIDTHS.default).toBe('1240px')
  })
})
