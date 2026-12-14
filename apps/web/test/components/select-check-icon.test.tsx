import { describe, expect, test } from 'bun:test'
import { MantineProvider, Select } from '@mantine/core'
import { fireEvent, render, screen } from '@testing-library/react'
import { theme } from '../../src/theme.ts'

/**
 * The selected option's check marker (matchdays.md §19, bug B6).
 *
 * **Regression test.** Mantine's `Select` ships `checkIconPosition: "left"`: the chosen option's
 * check icon sits *before* its label, pushing that row's text right — the chosen row reads as
 * "tabbed in" next to the others. The app's theme now puts the marker on the right, so every
 * option's text starts at the same x. Pinned here as DOM structure, because that is what the eye
 * sees: in every open option the label is the first element child, and the selected option's check
 * comes *after* its label.
 */

function ui(node: React.ReactNode) {
  return render(<MantineProvider theme={theme}>{node}</MantineProvider>)
}

describe('Select check marker (B6)', () => {
  test('every option starts with its label; the selected check sits after it', () => {
    ui(
      <Select
        label="Serie"
        data={[
          { value: '3', label: 'Bo3' },
          { value: '5', label: 'Bo5' },
        ]}
        value="3"
        allowDeselect={false}
      />,
    )

    fireEvent.click(screen.getByRole('combobox'))

    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(2)

    // no option's text is pushed right by a check icon in front of it
    for (const option of options) {
      expect(option.firstElementChild?.tagName).toBe('SPAN')
    }

    // the marker still exists — on the right: after the label, not before it
    const selected = screen.getByRole('option', { name: 'Bo3' })
    const check = selected.querySelector('svg')
    expect(check).toBeDefined()
    expect(check!.previousElementSibling?.tagName).toBe('SPAN')
  })

  test("the check hugs the label instead of the option's far edge", () => {
    ui(
      <Select
        label="Serie"
        data={[
          { value: '3', label: 'Bo3' },
          { value: '5', label: 'Bo5' },
        ]}
        value="3"
        allowDeselect={false}
      />,
    )

    fireEvent.click(screen.getByRole('combobox'))

    // Mantine's `[data-reverse]` rule pushes a right-positioned check to the far edge with
    // `space-between`; the theme overrides it so the marker sits immediately after the text.
    const selected = screen.getByRole('option', { name: 'Bo3' }) as HTMLElement
    expect(selected.style.justifyContent).toBe('flex-start')
  })
})
