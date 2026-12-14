import { describe, expect, test } from 'bun:test'
import type { GameResult, GameSide } from '@lol/shared'
import { MantineProvider } from '@mantine/core'
import { fireEvent, render, screen } from '@testing-library/react'
import type { GameDraft } from '../../../src/lib/matchdays/game-row.ts'

/**
 * The games table's W/L control (matchdays.md §1.1, §2.1).
 *
 * **Regression test for B5.** The W/L cell was a `NativeSelect` in a 72px column: the chosen value
 * plus Mantine's padding and chevron clipped `W`, `L` and `–` — in the primary action of the page,
 * the one a member taps at 23:40 on a phone. The control is now a segmented control: three tappable
 * letters, one tap per change, nothing to clip. What is pinned here is that the control exists as a
 * radiogroup, shows the row's result as active, and saves the **whole row** on a tap.
 */

const { GamesTable } = await import('../../../src/components/matchdays/GamesTable.tsx')

interface GameOverrides {
  result?: GameResult | null
  side?: GameSide | null
  vodUrl?: string | null
  vodNote?: string | null
}

function game(overrides: GameOverrides = {}) {
  return {
    id: 'g1',
    idx: 1,
    result: 'win' as GameResult | null,
    side: 'blue' as GameSide | null,
    vodUrl: null as string | null,
    vodNote: null as string | null,
    ...overrides,
  }
}

function ui(node: React.ReactNode) {
  return render(<MantineProvider>{node}</MantineProvider>)
}

describe('GamesTable W/L control', () => {
  test('is a segmented control showing the row result as active', () => {
    ui(<GamesTable games={[game()]} savingId={null} onSave={() => undefined} />)

    const group = screen.getByRole('radiogroup', { name: 'Ergebnis' })
    expect(group).toBeDefined()

    const win = screen.getByRole('radio', { name: 'W' }) as HTMLInputElement
    const loss = screen.getByRole('radio', { name: 'L' }) as HTMLInputElement
    const none = screen.getByRole('radio', { name: '–' }) as HTMLInputElement

    expect(win.checked).toBe(true)
    expect(loss.checked).toBe(false)
    expect(none.checked).toBe(false)
  })

  test('tapping L saves the whole row with result loss', () => {
    const calls: { gameId: string; draft: GameDraft }[] = []
    ui(
      <GamesTable
        games={[game({ vodUrl: 'https://vod/1', vodNote: '19:42 first blood' })]}
        savingId={null}
        onSave={(gameId, draft) => calls.push({ gameId, draft })}
      />,
    )

    fireEvent.click(screen.getByRole('radio', { name: 'L' }))

    expect(calls).toHaveLength(1)
    expect(calls[0]!.gameId).toBe('g1')
    expect(calls[0]!.draft).toEqual(
      expect.objectContaining({
        result: 'loss',
        side: 'blue',
        vodUrl: 'https://vod/1',
        vodNote: '19:42 first blood',
      }),
    )
  })

  test('tapping – clears the result', () => {
    const calls: GameDraft[] = []
    ui(
      <GamesTable
        games={[game()]}
        savingId={null}
        onSave={(_gameId, draft) => calls.push(draft)}
      />,
    )

    fireEvent.click(screen.getByRole('radio', { name: '–' }))

    expect(calls).toHaveLength(1)
    expect(calls[0]!.result).toBeNull()
  })
})
