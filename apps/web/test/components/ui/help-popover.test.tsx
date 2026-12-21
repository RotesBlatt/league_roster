import { describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { HelpPopover } from '../../../src/components/ui/HelpPopover.tsx'

function ui(node: React.ReactNode) {
  return render(<MantineProvider>{node}</MantineProvider>)
}

/**
 * §11.4: no hover-only facts. The `?` trigger names itself for screen readers, describes the
 * legend, and the legend opens on hover *and* on keyboard focus (the prototype's Pools panel is
 * the pattern) — Escape closes it again.
 */
describe('HelpPopover', () => {
  test('the trigger is an icon-only control with an accessible name', () => {
    ui(<HelpPopover label="How pool bands work">legend</HelpPopover>)

    expect(screen.getByRole('button', { name: 'How pool bands work' })).toBeDefined()
  })

  test('the legend is a tooltip the trigger describes', () => {
    ui(<HelpPopover label="help">Main — your default answer</HelpPopover>)

    const trigger = screen.getByRole('button')
    const panel = screen.getByRole('tooltip')
    expect(trigger.getAttribute('aria-describedby')).toBe(panel.id)
    expect(screen.getByText('Main — your default answer')).toBeDefined()
  })

  test('the legend is closed until hover or focus, and closes again after leave/blur', () => {
    ui(<HelpPopover label="help">legend</HelpPopover>)
    const trigger = screen.getByRole('button')
    // MantineProvider injects a <style> tag first, so take the wrapper from the trigger
    const wrapper = trigger.parentElement as HTMLElement
    const panel = screen.getByRole('tooltip')

    expect(panel.getAttribute('data-open')).toBe('false')

    // React synthesises mouseenter/leave from mouseover/mouseout at the root
    fireEvent.mouseOver(wrapper)
    expect(panel.getAttribute('data-open')).toBe('true')
    fireEvent.mouseOut(wrapper)
    expect(panel.getAttribute('data-open')).toBe('false')

    act(() => trigger.focus())
    expect(panel.getAttribute('data-open')).toBe('true')
    act(() => trigger.blur())
    expect(panel.getAttribute('data-open')).toBe('false')
  })

  test('Escape closes an open legend', () => {
    ui(<HelpPopover label="help">legend</HelpPopover>)
    const trigger = screen.getByRole('button')
    const panel = screen.getByRole('tooltip')

    act(() => trigger.focus())
    expect(panel.getAttribute('data-open')).toBe('true')
    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(panel.getAttribute('data-open')).toBe('false')
  })
})
