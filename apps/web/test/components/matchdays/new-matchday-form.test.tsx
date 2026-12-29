import { beforeEach, describe, expect, test } from 'bun:test'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { apiState, installApiMock, resetApiState } from '../../api-mock.ts'
import { installAuthMock } from '../../auth-mock.ts'

/**
 * The new-matchday form's date field (matchday-form-ux.md §2): the console `DatePicker`, not the
 * browser's native `<input type="date">`. The wiring is the point — the draft's `playDate`
 * (`YYYY-MM-DD`) must reach the segments and back, so the create body keeps the stored format.
 */
installApiMock()
installAuthMock()

const { NewMatchdayForm } = await import('../../../src/components/matchdays/NewMatchdayForm.tsx')

const renderForm = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MantineProvider>
      <QueryClientProvider client={queryClient}>
        <NewMatchdayForm slug="team-a" today="2026-12-01" />
      </QueryClientProvider>
    </MantineProvider>,
  )
}

const field = (name: string) => screen.getByRole('spinbutton', { name }) as HTMLInputElement

beforeEach(() => {
  resetApiState()
})

describe('NewMatchdayForm date field', () => {
  test('the date is the console control, not a native date input', () => {
    renderForm()
    expect(document.querySelector('input[type="date"]')).toBeNull()
    expect(field('Day')).toBeTruthy()
  })

  test('the draft default (the team’s today) shows in the segments', () => {
    renderForm()
    expect(field('Day').value).toBe('01')
    expect(field('Month').value).toBe('12')
    expect(field('Year').value).toBe('2026')
  })

  test('typing a date updates the draft and the create body keeps YYYY-MM-DD', async () => {
    renderForm()

    fireEvent.change(screen.getByLabelText('Opponent'), { target: { value: 'Anes' } })
    fireEvent.change(field('Day'), { target: { value: '15' } })

    const button = screen.getByRole('button', { name: 'Anlegen' })
    expect(button.getAttribute('disabled')).toBeNull()

    fireEvent.click(button)
    await Bun.sleep(0)
    expect((apiState.sentMatchdayCreate as { playDate: string }).playDate).toBe('2026-12-15')
  })
})

/**
 * The new-matchday form's time field (matchday-form-ux.md §2): the console `TimePicker`, not the
 * browser's native `<input type="time">`. Bad typed text keeps the last valid time, surfaces the
 * form's inline error, and blocks submit — nothing invalid can be created.
 */
describe('NewMatchdayForm time field', () => {
  const timeField = () => screen.getByRole('combobox', { name: 'Start time' }) as HTMLInputElement
  const button = () => screen.getByRole('button', { name: 'Anlegen' })

  test('the time is the console control, not a native time input', () => {
    renderForm()
    expect(document.querySelector('input[type="time"]')).toBeNull()
    expect(timeField().value).toBe('19:00')
  })

  test('picking a time updates the draft and the create body carries startMinute', async () => {
    renderForm()

    fireEvent.change(screen.getByLabelText('Opponent'), { target: { value: 'Anes' } })
    fireEvent.click(timeField())
    fireEvent.click(screen.getByRole('option', { name: '20:15' }))

    expect(button().getAttribute('disabled')).toBeNull()

    fireEvent.click(button())
    await Bun.sleep(0)
    expect((apiState.sentMatchdayCreate as { startMinute: number }).startMinute).toBe(1215)
  })

  test('bad typed text surfaces the inline error and blocks submit', () => {
    renderForm()

    fireEvent.change(screen.getByLabelText('Opponent'), { target: { value: 'Anes' } })
    fireEvent.change(timeField(), { target: { value: '25:00' } })

    expect(screen.getByText('The start time is missing or invalid.')).toBeTruthy()
    expect(button().getAttribute('disabled')).toBe('')
  })

  test('fixing the text clears the error and the last valid time is what submits', async () => {
    renderForm()

    fireEvent.change(screen.getByLabelText('Opponent'), { target: { value: 'Anes' } })
    fireEvent.change(timeField(), { target: { value: '25:00' } })
    fireEvent.change(timeField(), { target: { value: '20:00' } })

    expect(screen.queryByText('The start time is missing or invalid.')).toBeNull()
    expect(button().getAttribute('disabled')).toBeNull()

    fireEvent.click(button())
    await Bun.sleep(0)
    expect((apiState.sentMatchdayCreate as { startMinute: number }).startMinute).toBe(1200)
  })
})

/**
 * The opponent field (matchday-form-ux.md §2): a console combobox fed by `GET /opponents?q=`. Focus
 * shows the team's recent opponents, typing asks the endpoint for the narrowed list, picking fills
 * the field — and a name that is not suggested stays usable as free text.
 */
describe('NewMatchdayForm opponent field', () => {
  const opponentField = () => screen.getByRole('combobox', { name: 'Opponent' }) as HTMLInputElement

  beforeEach(() => {
    apiState.opponentSuggestions = {
      data: {
        opponents: [
          { id: 'o1', name: 'Anes' },
          { id: 'o2', name: 'Anestris' },
        ],
      },
      error: null,
      status: 200,
    }
  })

  test('focus opens the suggestion list and picking fills the field', async () => {
    renderForm()

    fireEvent.focus(opponentField())
    expect(await screen.findByRole('option', { name: 'Anes' })).toBeTruthy()
    expect((apiState.sentOpponentQuery as { q: string }).q).toBe('')

    fireEvent.click(screen.getByRole('option', { name: 'Anestris' }))
    expect(opponentField().value).toBe('Anestris')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('typing asks the endpoint for the narrowed list and the pick reaches the create body', async () => {
    renderForm()

    fireEvent.focus(opponentField())
    fireEvent.change(opponentField(), { target: { value: 'An' } })
    await screen.findByRole('option', { name: 'Anes' })
    expect((apiState.sentOpponentQuery as { q: string }).q).toBe('An')

    fireEvent.click(screen.getByRole('option', { name: 'Anes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
    await Bun.sleep(0)
    expect((apiState.sentMatchdayCreate as { opponentName: string }).opponentName).toBe('Anes')
  })

  test('free text that is not suggested still submits', async () => {
    renderForm()

    fireEvent.focus(opponentField())
    fireEvent.change(opponentField(), { target: { value: 'Brandneu' } })

    const submit = screen.getByRole('button', { name: 'Anlegen' })
    expect(submit.getAttribute('disabled')).toBeNull()
    fireEvent.click(submit)
    await Bun.sleep(0)
    expect((apiState.sentMatchdayCreate as { opponentName: string }).opponentName).toBe('Brandneu')
  })
})
