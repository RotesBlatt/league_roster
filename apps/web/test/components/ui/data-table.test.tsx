import { describe, expect, test } from 'bun:test'
import { render } from '@testing-library/react'
import { DataTable } from '../../../src/components/ui/DataTable.tsx'

/**
 * The data-table shell (ui-rework.md §11.3): a flat surface-1 container that wraps any table.
 * Row look (hover tint, selected wash) lives in its CSS; here we pin the structure and that
 * div props land on the shell.
 */
describe('DataTable', () => {
  test('wraps its children and forwards div props to the shell', () => {
    const { container, getByText } = render(
      <DataTable aria-label="Roster">
        <table>
          <tbody>
            <tr data-selected="true">
              <td>Lee Sin</td>
            </tr>
          </tbody>
        </table>
      </DataTable>,
    )
    expect(getByText('Lee Sin')).toBeDefined()
    expect(container.querySelector('[aria-label="Roster"]')).not.toBeNull()
  })
})
