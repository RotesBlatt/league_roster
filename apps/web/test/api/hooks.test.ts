import { beforeEach, describe, expect, test } from 'bun:test'
import type { ProfileDto, RiotAccountDto } from '@lol/api/schema-types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { apiState, installApiMock, resetApiState } from '../api-mock.ts'

/**
 * The profile hooks. Their only real logic is **cache behaviour** — a save must not need a
 * refetch, and an account change must invalidate the list — so that is what is pinned here.
 * The network edge is the shared `api-mock.ts`, like every other UI test.
 */
installApiMock()

const {
  useAddRiotAccount,
  usePlayerGames,
  useAddRosterEntry,
  useProfile,
  useRankHistory,
  useRiotAccounts,
  useRoster,
  useSaveProfile,
} = await import('../../src/api/hooks.ts')

const profile: ProfileDto = {
  displayName: 'Julius',
  preferredRole: 'MID',
  birthday: null,
  updatedAt: 0,
}

const account = (over: Partial<RiotAccountDto> = {}): RiotAccountDto => ({
  id: 'acc-1',
  gameName: 'Hide on bush',
  tagLine: 'EUW',
  platform: 'euw1',
  isMain: true,
  verifiedAt: null,
  unreadable: false,
  fetchedAt: null,
  reResolvedAt: null,
  summonerLevel: null,
  profileIconId: null,
  ranks: { solo: null, flex: null, ranked5: null },
  ...over,
})

/** One client per render, so no state leaks between tests. */
function renderWithQuery<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children)

  return { client, ...renderHook(hook, { wrapper }) }
}

beforeEach(() => {
  resetApiState()
})

describe('useProfile', () => {
  test('exposes the profile the API returned', async () => {
    apiState.profile = { data: profile, error: null, status: 200 }

    const { result } = renderWithQuery(() => useProfile())

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(profile)
  })

  test('a save seeds the cache: the page does not refetch to show what it just wrote', async () => {
    apiState.profile = { data: profile, error: null, status: 200 }
    apiState.profileSave = {
      data: { ...profile, displayName: 'Jules' },
      error: null,
      status: 200,
    }

    const { result } = renderWithQuery(() => ({ read: useProfile(), save: useSaveProfile() }))

    await waitFor(() => expect(result.current.read.isSuccess).toBe(true))
    const readsBefore = apiState.calls.profileGet

    result.current.save.mutate({
      displayName: 'Jules',
      preferredRole: 'MID',
      birthday: null,
    })

    await waitFor(() => expect(result.current.save.isSuccess).toBe(true))
    expect(apiState.sentProfile).toEqual({
      displayName: 'Jules',
      preferredRole: 'MID',
      birthday: null,
    })
    // the cached read now carries the saved value, and no second GET was made
    expect(apiState.calls.profileGet).toBe(readsBefore)
    await waitFor(() => expect(result.current.read.data?.displayName).toBe('Jules'))
  })
})

describe('useRiotAccounts', () => {
  test('adding an account invalidates the list, so ordering and the main flag come from the server', async () => {
    apiState.riotAccountList = { data: [account()], error: null, status: 200 }
    apiState.riotAccountAdd = {
      data: account({ id: 'acc-2', isMain: false }),
      error: null,
      status: 200,
    }

    const { result } = renderWithQuery(() => ({
      list: useRiotAccounts(),
      add: useAddRiotAccount(),
    }))

    await waitFor(() => expect(result.current.list.isSuccess).toBe(true))
    const readsBefore = apiState.calls.riotAccountsGet

    result.current.add.mutate({ gameName: 'Smurf', tagLine: 'EUW', platform: 'na1' })

    await waitFor(() => expect(result.current.add.isSuccess).toBe(true))
    expect(apiState.sentAccount).toEqual({ gameName: 'Smurf', tagLine: 'EUW', platform: 'na1' })
    await waitFor(() => expect(apiState.calls.riotAccountsGet).toBe(readsBefore + 1))
  })
})

describe('useRankHistory', () => {
  test('reads one account’s history by id', async () => {
    const history = [
      {
        queue: 'solo' as const,
        tier: 'GOLD' as const,
        division: 'II' as const,
        lp: 45,
        recordedAt: 123,
      },
    ]
    apiState.rankHistory = { data: history, error: null, status: 200 }

    const { result } = renderWithQuery(() => useRankHistory('acc-1'))

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(apiState.sentRankHistoryId).toBe('acc-1')
    expect(apiState.calls.rankHistoryGet).toBe(1)
    expect(result.current.data).toEqual(history)
  })

  test('does not ask for history while the account row is collapsed', async () => {
    apiState.rankHistory = { data: [], error: null, status: 200 }

    renderWithQuery(() => useRankHistory('acc-1', false))
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(apiState.calls.rankHistoryGet).toBe(0)
    expect(apiState.sentRankHistoryId).toBeUndefined()
  })
})

describe('useRoster', () => {
  test('reads the team in the URL, and a write refreshes that list', async () => {
    apiState.rosterList = {
      data: [
        {
          id: 'e1',
          userId: 'u1',
          displayName: 'Jules',
          role: 'MID',
          note: null,
          isActive: true,
          mainAccount: null,
        },
      ],
      error: null,
      status: 200,
    }

    const { result } = renderWithQuery(() => ({
      list: useRoster('alpha'),
      add: useAddRosterEntry('alpha'),
    }))

    await waitFor(() => expect(result.current.list.isSuccess).toBe(true))
    const readsBefore = apiState.calls.rosterGet

    result.current.add.mutate({ userId: 'u2', note: 'sub' })

    await waitFor(() => expect(result.current.add.isSuccess).toBe(true))
    expect(apiState.sentRoster).toEqual({ userId: 'u2', note: 'sub' })
    await waitFor(() => expect(apiState.calls.rosterGet).toBe(readsBefore + 1))
  })
})

describe('usePlayerGames', () => {
  test('asks for ten games per page and keeps the page size when loading more', async () => {
    apiState.matchGames = {
      data: { games: [], nextCursor: 'c2', scope: 'all' },
      error: null,
      status: 200,
    }

    const { result } = renderWithQuery(() => usePlayerGames('alpha', 'u1'))
    await waitFor(() => expect(apiState.sentGamesQuery).toBeDefined())
    expect(apiState.sentGamesQuery).toMatchObject({ player: 'u1', limit: 10 })
    expect(apiState.sentGamesQuery).not.toHaveProperty('cursor')

    await waitFor(() => expect(result.current.hasNextPage).toBe(true))
    await result.current.fetchNextPage()
    await waitFor(() =>
      expect(apiState.sentGamesQuery).toMatchObject({ player: 'u1', limit: 10, cursor: 'c2' }),
    )
  })
})

describe('usePlayerGames caching', () => {
  test('a fresh cached page is reused on remount instead of refetching', async () => {
    apiState.matchGames = {
      data: { games: [], nextCursor: null, scope: 'all' },
      error: null,
      status: 200,
    }

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children)

    const first = renderHook(() => usePlayerGames('alpha', 'u1'), { wrapper })
    await waitFor(() => expect(apiState.calls.gamesGet).toBe(1))
    first.unmount()

    renderHook(() => usePlayerGames('alpha', 'u1'), { wrapper })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(apiState.calls.gamesGet).toBe(1)
  })
})
