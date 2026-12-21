import { describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { render, screen } from '@testing-library/react'
import { PageContainer } from '../../src/components/layout/PageContainer.tsx'
import { pageWidthFor } from '../../src/lib/ui/page-container.ts'

/**
 * The centred column: every page and the header render inside this, so the width has to come
 * from the size map rather than a per-page `maw` (ui-rework.md §5).
 */
describe('PageContainer', () => {
  test('renders its children inside a column that defaults to 1240px', () => {
    render(
      <MantineProvider>
        <PageContainer>page body</PageContainer>
      </MantineProvider>,
    )

    expect(screen.getByText('page body').style.maxWidth).toBe('1240px')
  })

  test('a narrow or wide page gets its width from the same map', () => {
    render(
      <MantineProvider>
        <PageContainer width="narrow">auth body</PageContainer>
        <PageContainer width="wide">planner body</PageContainer>
      </MantineProvider>,
    )

    expect(screen.getByText('auth body').style.maxWidth).toBe('40rem')
    expect(screen.getByText('planner body').style.maxWidth).toBe('88rem')
  })

  test('the planner route opts into the wide column, every other page stays default', () => {
    expect(pageWidthFor('/t/alpha/planner')).toBe('wide')
    expect(pageWidthFor('/t/alpha/roster')).toBe('default')
    expect(pageWidthFor('/t/alpha/planner/extra')).toBe('default')
  })
})
