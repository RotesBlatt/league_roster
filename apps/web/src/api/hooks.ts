import type { Me, ProfileDto } from '@lol/api/schema-types'
import type { PoolLists, Role } from '@lol/shared'
import {
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { GamePatchBody } from '../lib/matchdays/game-row.ts'
import type { MatchdayBody } from '../lib/matchdays/matchday-form.ts'
import type { MatchdayPatchBody } from '../lib/matchdays/metadata.ts'
import type { EnemyState } from '../lib/matchdays/scouting.ts'
import type { TournamentBody } from '../lib/matches/tournament-form.ts'
import type { DayIntervals } from '../lib/planner/availability-grid.ts'
import type { AccountBody, ProfileBody } from '../lib/profile/profile-form.ts'
import { ApiError, api, unwrap } from './api.ts'

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => unwrap(api.me.get()),
    retry: false,
    staleTime: 30_000,
  })
}

/** The teams I may act as (`GET /api/teams`) — what the switcher lists. */
export function useMyTeams() {
  return useQuery({
    queryKey: ['teams'],
    queryFn: () => unwrap(api.teams.get()),
    retry: false,
  })
}

export function useInvites(slug: string, enabled = true) {
  return useQuery({
    queryKey: ['invites', slug],
    queryFn: () => unwrap(api.teams({ slug }).invites.get()),
    enabled: enabled && slug.length > 0,
  })
}

export function useMembers(slug: string, enabled = true) {
  return useQuery({
    queryKey: ['members', slug],
    queryFn: () => unwrap(api.teams({ slug }).members.get()),
    enabled: enabled && slug.length > 0,
  })
}

/**
 * `POST /api/teams`. There is no tenant in the URL yet, so this is the one team action that
 * takes no slug. Seeding `['me']` is what turns the app from "no team" into that team
 * without a refetch.
 */
export function useCreateTeam() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { name: string; shortName?: string }) => unwrap(api.teams.post(input)),
    onSuccess: (me: Me) => {
      queryClient.setQueryData(['me'], me)
      // a second team has to show up in the switcher without a reload
      void queryClient.invalidateQueries({ queryKey: ['teams'] })
    },
  })
}

export function useRefreshMe() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.me.get()),
    onSuccess: (me: Me) => queryClient.setQueryData(['me'], me),
  })
}

/** Cache keys in one place, so "what does saving invalidate?" is answerable here. */
export const PROFILE_KEY = ['profile'] as const
export const RIOT_ACCOUNTS_KEY = ['riot-accounts'] as const
export const PASSWORD_KEY = ['password'] as const

/** Whether the signed-in user already has a password (drives Set vs Change in the profile). */
export function usePasswordStatus() {
  return useQuery({
    queryKey: PASSWORD_KEY,
    queryFn: () => unwrap(api.me.password.get()),
    retry: false,
  })
}

/** Set or change the password: the API decides which shape the body means. */
export function useSavePassword() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { newPassword: string; currentPassword?: string }) =>
      unwrap(api.me.password.post(body)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PASSWORD_KEY }),
  })
}

/**
 * The player's own profile — global, not team-scoped, like the API route behind it.
 * `null` data is the normal "never set up" answer, not an error.
 */
export function useProfile() {
  return useQuery({
    queryKey: PROFILE_KEY,
    queryFn: () => unwrap(api.me.profile.get()),
    retry: false,
  })
}

/**
 * A save returns the stored row, so it is seeded into the cache instead of invalidated: the form
 * would otherwise refetch exactly the value it just received (and flash while doing it).
 */
export function useSaveProfile() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: ProfileBody) => unwrap(api.me.profile.put(body)),
    onSuccess: (profile: ProfileDto) => queryClient.setQueryData(PROFILE_KEY, profile),
  })
}

export function useRiotAccounts() {
  return useQuery({
    queryKey: RIOT_ACCOUNTS_KEY,
    queryFn: () => unwrap(api.me['riot-accounts'].get()),
    retry: false,
  })
}

/**
 * The three account writes invalidate the list rather than patching it: the server decides
 * ordering (main first) and promotion (deleting the main promotes another), and a client-side
 * guess would disagree with it.
 */
export function useAddRiotAccount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: AccountBody) => unwrap(api.me['riot-accounts'].post(body)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RIOT_ACCOUNTS_KEY }),
  })
}

export function useRemoveRiotAccount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => unwrap(api.me['riot-accounts']({ id }).delete()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RIOT_ACCOUNTS_KEY }),
  })
}

export function useSwitchMainRiotAccount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => unwrap(api.me['riot-accounts']({ id }).main.put()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RIOT_ACCOUNTS_KEY }),
  })
}

const RANK_HISTORY_KEY = ['rank-history'] as const

/** One account's rank history; enabled only while the account row is expanded. */
export function useRankHistory(accountId: string, enabled = true) {
  return useQuery({
    queryKey: [...RANK_HISTORY_KEY, accountId],
    queryFn: () => unwrap(api.me['riot-accounts']({ id: accountId })['rank-history'].get()),
    enabled: enabled && accountId.length > 0,
    retry: false,
  })
}

/**
 * The champion cache: ids, names, icons and which patch they came from (hexserve-champion-data.md
 * §6). Global — one payload for the whole app, not per team.
 *
 * The key is not exported: nothing invalidates it by hand. The patch changes on the dump's clock,
 * so the `staleTime` below is the only refresh trigger there should be.
 */
const CHAMPIONS_KEY = ['champions'] as const

/**
 * How long an open tab may keep rendering the champion payload it already has.
 *
 * Minutes, not the whole session: a patch lands every ~2 weeks, but someone who leaves the app
 * open overnight should not keep seeing last patch's names — and a non-patch request is cheap
 * (one version check, or nothing when the cache is warm), so freshness wins over request count.
 */
export const CHAMPION_STALE_MS = 5 * 60_000

/**
 * The champion cache the whole app shares: the header chip and every champion render read this one
 * query, so a remount inside `CHAMPION_STALE_MS` costs no request.
 *
 * `retry: false` because callers render placeholders while they have no data — a failing dump must
 * not look like a spinner that never ends.
 */
export function useChampions() {
  return useQuery({
    queryKey: CHAMPIONS_KEY,
    queryFn: () => unwrap(api.champions.get()),
    staleTime: CHAMPION_STALE_MS,
    retry: false,
  })
}

export const POOLS_KEY = ['pools'] as const

/**
 * The team's champion pools: one row per roster entry, each with their three ordered lists.
 *
 * One query for every column on purpose (champion-pools.md §7): the page is opened during champ
 * select on a second screen, so it must be one read, not five. `slug` is in the key because the
 * roster is what decides who is shown.
 */
export function usePools(slug: string) {
  return useQuery({
    queryKey: [...POOLS_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).pools.get()),
    enabled: slug.length > 0,
  })
}

/**
 * `PUT /api/pools` — always the whole pool, never one entry (champion-pools.md §5).
 *
 * Every pool cache is invalidated, not just this team's: the pool belongs to the person, so the
 * same write has to show up for every team they are in — and the server decides the order, so a
 * locally patched row would only disagree with the next read.
 *
 * A stale `version` rejects with `ApiError` and `status === 409`; showing that to the user is the
 * page's job, because only the page knows which column is open.
 */
export function useSavePool() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { version: number; lists: PoolLists }) => unwrap(api.pools.put(input)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: POOLS_KEY }),
  })
}

export const ROSTER_KEY = ['roster'] as const

/**
 * A team's roster — the join, not a copy. `slug` is in the key because two teams can be open in
 * two tabs, and they are different lists.
 */
export function useRoster(slug: string) {
  return useQuery({
    queryKey: [...ROSTER_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).roster.get()),
    enabled: slug.length > 0,
  })
}

export type RosterWrite = {
  /** which of his accounts this team uses; null/absent = follow his main */
  accountId?: string | null
  note?: string | null
  roleOverride?: Role | null
  isActive?: boolean
}

/**
 * Every roster write invalidates the list rather than patching it: the server decides ordering and
 * the join, so a locally guessed row would disagree with what the next render shows.
 */
export function useAddRosterEntry(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { userId: string } & RosterWrite) =>
      unwrap(api.teams({ slug }).roster.post(body)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...ROSTER_KEY, slug] }),
  })
}

export function useUpdateRosterEntry(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & RosterWrite) =>
      unwrap(api.teams({ slug }).roster({ id }).patch(body)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...ROSTER_KEY, slug] }),
  })
}

export function useRemoveRosterEntry(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => unwrap(api.teams({ slug }).roster({ id }).delete()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...ROSTER_KEY, slug] }),
  })
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

export const PLANNER_KEY = ['planner'] as const
export const PLANNER_TEMPLATE_KEY = ['planner-template'] as const

/**
 * The two visible weeks, everyone's answers and the windows they enable. The API derives the
 * window from the team's clock, so this query is always "now" — there is no stored current week
 * to go stale.
 */
export function usePlanner(slug: string) {
  return useQuery({
    queryKey: [...PLANNER_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).planner.get()),
    enabled: slug.length > 0,
  })
}

/** The caller's standing times — the same grid shape a week save takes. */
export function usePlannerTemplate(slug: string) {
  return useQuery({
    queryKey: [...PLANNER_TEMPLATE_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).planner.template.get()),
    enabled: slug.length > 0,
  })
}

/**
 * Saving a week invalidates the planner rather than patching it: the summary is computed from
 * everyone's rows, so the server's version of "what is playable now" is the only correct one.
 */
export function useSaveWeek(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ startsOn, days }: { startsOn: string; days: DayIntervals[] }) =>
      unwrap(api.teams({ slug }).planner({ startsOn }).put({ days })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...PLANNER_KEY, slug] }),
  })
}

/** A standing schedule is not an answer, so only the template cache has to change. */
export function useSaveTemplate(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (days: DayIntervals[]) =>
      unwrap(api.teams({ slug }).planner.template.put({ days })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...PLANNER_TEMPLATE_KEY, slug] }),
  })
}

/**
 * The captain's window moves. Both invalidate the planner: the window is team state, so the next
 * render has to come from the server rather than from a locally guessed offset.
 */
export function useSkipWindow(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (weeks: 1 | -1) => unwrap(api.teams({ slug }).planner.skip.post({ weeks })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...PLANNER_KEY, slug] }),
  })
}

export function useResetWindow(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.teams({ slug }).planner.reset.post()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...PLANNER_KEY, slug] }),
  })
}

/** Any week by its Monday — how history is read, and how an opened week is edited (§5). */
export function useWeek(slug: string, startsOn: string | null) {
  return useQuery({
    queryKey: [...PLANNER_KEY, slug, 'week', startsOn],
    queryFn: () =>
      unwrap(
        api
          .teams({ slug })
          .planner({ startsOn: startsOn ?? '' })
          .get(),
      ),
    enabled: slug.length > 0 && startsOn !== null,
  })
}

/**
 * Captain only. "We looked, there is nothing this week" (§12.11) — a label, not a skip: the window
 * does not move and answers stay, so both the planner and any open history copy must refresh.
 */
export function useSetNoPractice(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ startsOn, noPractice }: { startsOn: string; noPractice: boolean }) =>
      unwrap(api.teams({ slug }).planner({ startsOn })['no-practice'].post({ noPractice })),
    onSuccess: (_result, { startsOn }) => {
      void queryClient.invalidateQueries({ queryKey: [...PLANNER_KEY, slug] })
      void queryClient.invalidateQueries({ queryKey: [...PLANNER_KEY, slug, 'week', startsOn] })
    },
  })
}

/** Captain only. Opening a finished week changes writing, never visibility. */
export function useUnlockWeek(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ startsOn, unlocked }: { startsOn: string; unlocked: boolean }) =>
      unwrap(api.teams({ slug }).planner({ startsOn }).unlock.post({ unlocked })),
    onSuccess: (_result, { startsOn }) => {
      void queryClient.invalidateQueries({ queryKey: [...PLANNER_KEY, slug] })
      void queryClient.invalidateQueries({ queryKey: [...PLANNER_KEY, slug, 'week', startsOn] })
    },
  })
}

export const GAMES_KEY = ['games'] as const

/**
 * `POST /api/teams/:slug/matches` — enter a scrim by hand (match-history.md §5.8).
 *
 * Invalidates the whole games key for this team, not just the current scope: the new row belongs to
 * whichever tabs its kind puts it in, and a second tab open on "Scrim" must see it too. The body is
 * built by `toBody` from the form's draft — the same shape the route validates.
 */
export function useCreateManualMatch(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      unwrap(api.teams({ slug }).matches.post(body as never)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...GAMES_KEY, slug] })
    },
  })
}

/**
 * The team's note on one game (match-history.md §5.5, §9).
 *
 * Invalidates the whole games key for this team: the note is the same row in the team list and in
 * every player's log, so patching only the open one would leave another tab disagreeing.
 */
export function useSetMatchNote(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ matchId, note }: { matchId: string; note: string }) =>
      unwrap(api.teams({ slug }).matches({ matchId }).annotation.patch({ note })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...GAMES_KEY, slug] })
    },
  })
}

export const STATS_KEY = ['stats'] as const

/**
 * `GET /api/teams/:slug/stats` — every player's champion stats (match-history.md §8).
 *
 * No scope in the key because there is no scope: the page shows all games by product decision, and
 * the API takes no such parameter.
 */
export function useTeamStats(slug: string) {
  return useQuery({
    queryKey: [...STATS_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).stats.get()),
    enabled: slug.length > 0,
  })
}

const PLAYER_GAMES_PAGE_SIZE = 10
const PLAYER_GAMES_STALE_MS = 60_000

/**
 * One player's games, newest first — the log beside their champion table (§9).
 *
 * Reuses the games endpoint with `player` set: the filter narrows the team's rows to this person, so
 * a teammate in the same match does not appear in somebody else's log.
 *
 * Ten games per page: the log opens inside a row expansion, so the full 50-row default makes opening
 * a player wait on more rows than fit on screen. The query options are shared with the prefetch
 * below so the cache key and page size cannot drift.
 */
function playerGamesOptions(slug: string, userId: string) {
  return {
    queryKey: [...GAMES_KEY, slug, 'player', userId] as const,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }: { pageParam: string | null }) => {
      const query: { player: string; cursor?: string; limit: number } = {
        player: userId,
        limit: PLAYER_GAMES_PAGE_SIZE,
      }
      if (pageParam) query.cursor = pageParam
      return unwrap(api.teams({ slug }).matches.get({ query }))
    },
    getNextPageParam: (lastPage: { nextCursor: string | null }) => lastPage.nextCursor,
    staleTime: PLAYER_GAMES_STALE_MS,
  }
}

export function usePlayerGames(slug: string, userId: string) {
  return useInfiniteQuery({
    ...playerGamesOptions(slug, userId),
    enabled: slug.length > 0 && userId.length > 0,
  })
}

/** Warm the first page of one player's log so opening their row does not wait on a request. */
export function prefetchPlayerGames(queryClient: QueryClient, slug: string, userId: string) {
  if (slug.length === 0 || userId.length === 0) return
  void queryClient.infiniteQuery(playerGamesOptions(slug, userId)).catch(() => undefined)
}

const REFRESH_KEY = ['match-refresh'] as const

/**
 * The team's refresh state (§9): may the button be pressed, when did it last run, how did it go.
 *
 * Read from the **server** rather than remembered in the component. A countdown derived from a local
 * timestamp resets on every reload, and then the button looks pressable while the server answers
 * `429` — which reads as a bug instead of as a rule.
 */
export function useRefreshState(slug: string) {
  return useQuery({
    queryKey: [...REFRESH_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).matches.refresh.get()),
    enabled: slug.length > 0,
  })
}

/**
 * **Refresh now** (§4.6) — the same sync the hourly loop runs, bounded and rate-limited.
 *
 * `onSettled` invalidates the state either way: a `429` is the server telling the button its
 * countdown was stale, and a success changes what the "stand" line says. The lists are refetched
 * once on success — one refetch, not a poll loop (§9).
 */
export function useRefreshMatches(slug: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => unwrap(api.teams({ slug }).matches.refresh.post()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...STATS_KEY, slug] })
      // prefix match: this also reaches `[games, slug, 'player', id]`
      void queryClient.invalidateQueries({ queryKey: [...GAMES_KEY, slug] })
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [...REFRESH_KEY, slug] }),
  })
}

const BACKFILL_KEY = ['match-backfill'] as const

/**
 * The team's backfill state (match-history.md §4.5): the scope, the counts, and whether it is done.
 *
 * **Polled while a run walks, and only then.** Watching `2 / 5` become `5 / 5` is how a captain knows
 * the empty table is filling; polling a finished run forever would be a request every three seconds
 * for a number that cannot change.
 */
export function useBackfillState(slug: string) {
  return useQuery({
    queryKey: [...BACKFILL_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).matches.backfill.get()),
    enabled: slug.length > 0,
    refetchInterval: (query) =>
      query.state.data?.backfill?.progress.status === 'running' ? 3_000 : false,
  })
}

/**
 * **Load past games** (§4.5) — a captain's action, answered `202` because the walk runs behind it.
 *
 * The state is invalidated on success so the poll starts immediately; the stats and games queries are
 * invalidated too, so a fast run shows up without a reload.
 */
export function useStartBackfill(slug: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (games: number) => unwrap(api.teams({ slug }).matches.backfill.post({ games })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...BACKFILL_KEY, slug] })
      void queryClient.invalidateQueries({ queryKey: [...STATS_KEY, slug] })
      void queryClient.invalidateQueries({ queryKey: [...GAMES_KEY, slug] })
    },
  })
}

const TOURNAMENTS_KEY = ['tournaments'] as const

/**
 * The team's recorded tournament codes (match-history.md §4.7).
 *
 * Read by **every member**, because recording a code is a member action — the same rule as entering a
 * match by hand (§10.14). What the panel shows is polling state, not a permission.
 */
export function useTournaments(slug: string) {
  return useQuery({
    queryKey: [...TOURNAMENTS_KEY, slug],
    queryFn: () => unwrap(api.teams({ slug }).tournaments.get()),
    enabled: slug.length > 0,
  })
}

/**
 * Record a code. On success the stats are invalidated too: linking a code can turn games that were
 * "Custom" into "Tournament" once the next cycle polls it, so a stale champion table would be a lie.
 */
export function useCreateTournament(slug: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: TournamentBody) => unwrap(api.teams({ slug }).tournaments.post(body)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...TOURNAMENTS_KEY, slug] })
      void queryClient.invalidateQueries({ queryKey: [...STATS_KEY, slug] })
    },
  })
}

/**
 * Remove a recorded code (match-history.md §4.7) — the undo for a paste that was wrong.
 *
 * The stats are invalidated as well as the list: unlinking changes the games' **kind**, so a
 * champion table still calling them "Tournament" would be showing a label we just deleted.
 */
export function useDeleteTournamentCode(slug: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (code: string) => unwrap(api.teams({ slug }).tournaments.codes({ code }).delete()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...TOURNAMENTS_KEY, slug] })
      void queryClient.invalidateQueries({ queryKey: [...STATS_KEY, slug] })
    },
  })
}

export const OPPONENTS_KEY = ['opponents'] as const

/**
 * `GET /api/teams/:slug/opponents?q=` — the new-matchday form's opponent suggestions
 * (matchday-form-ux.md §2): substring match, top 8, most recently played first. An empty `q`
 * returns the team's recent opponents, which is what focus shows before anything is typed.
 */
export function useOpponentSuggestions(slug: string, q: string, enabled = true) {
  return useQuery({
    queryKey: [...OPPONENTS_KEY, slug, q],
    queryFn: () => unwrap(api.teams({ slug }).opponents.get({ query: { q } })),
    enabled: enabled && slug.length > 0,
  })
}

export const MATCHDAYS_KEY = ['matchdays'] as const

/** What the list needs from a filter: nothing for the default view (§10.4). */
export interface MatchdayFilter {
  from?: string
  to?: string
  type?: string
}

/**
 * `GET /api/teams/:slug/matchdays` — the fixture record, newest first, with each row's derived
 * score and outcome plus **the team's today** (§4, §7).
 *
 * Unfiltered by default: the page needs `today` before it can name a window, and the API's
 * `from`/`to` are for an explicit range someone shares, not for a default this client can build.
 */
export function useMatchdays(slug: string, filter: MatchdayFilter = {}) {
  return useQuery({
    queryKey: [
      ...MATCHDAYS_KEY,
      slug,
      filter.type ?? 'all',
      filter.from ?? 'all',
      filter.to ?? 'all',
    ],
    queryFn: () => unwrap(api.teams({ slug }).matchdays.get({ query: filter as never })),
    enabled: slug.length > 0,
  })
}

/**
 * `POST /api/teams/:slug/matchdays` — **any member** creates (§12): the fixture is team work, not an
 * admin task. Invalidates the whole list for this team, because a new row belongs in every window.
 */
export function useCreateMatchday(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: MatchdayBody) => unwrap(api.teams({ slug }).matchdays.post(body as never)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...MATCHDAYS_KEY, slug] })
    },
  })
}

/**
 * One matchday with its games and its enemy roster (§14).
 *
 * Read by any member; the score and outcome in the payload are the API's, derived from the game
 * rows (§4) — this page never counts anything itself.
 */
export function useMatchday(slug: string, matchId: string) {
  return useQuery({
    queryKey: [...MATCHDAYS_KEY, slug, 'one', matchId],
    queryFn: () => unwrap(api.teams({ slug }).matchdays({ matchId }).get()),
    enabled: slug.length > 0 && matchId.length > 0,
  })
}

/**
 * Record one game's result, side, VOD and note (§2.1). Any member (§12) — this is typed at 23:40 on
 * a phone, so the row saves itself instead of waiting for a form submit.
 *
 * Invalidates the whole matchdays key for this team, not just the detail: the archive list and its
 * Bilanz are derived from exactly these rows, and a second tab must not keep disagreeing.
 */
export function useRecordGame(slug: string, matchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ gameId, body }: { gameId: string; body: GamePatchBody }) =>
      unwrap(
        api
          .teams({ slug })
          .matchdays({ matchId })
          .games({ gameId })
          .patch(body as never),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...MATCHDAYS_KEY, slug] })
    },
  })
}

/**
 * The multisearch import (§5.3): paste, preview, confirm. Any member (§12).
 *
 * The body is the raw text the member pasted — URL or a plain `Name#TAG` list — because the **API**
 * runs the same shared parser this page previewed. Sending parsed accounts would let a changed
 * third-party format slip past the one place that validates it.
 */
export function useImportEnemyPlayers(slug: string, matchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { multisearchUrl?: string; accounts?: string }) =>
      unwrap(
        api
          .teams({ slug })
          .matchdays({ matchId })
          ['enemy-players'].import.post(body as never),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...MATCHDAYS_KEY, slug] })
    },
  })
}

/**
 * Role, kind and "this account isn't a player" (§5.4, §6). Any member assigns: the link carries no
 * roles, and a role cannot be inferred from a Riot ID, so a human held the pen.
 */
export function useUpdateEnemyPlayer(slug: string, matchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ playerId, body }: { playerId: string; body: Partial<EnemyState> }) =>
      unwrap(
        api
          .teams({ slug })
          .matchdays({ matchId })
          ['enemy-players']({ playerId })
          .patch(body as never),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...MATCHDAYS_KEY, slug] })
    },
  })
}

/**
 * Edit a matchday's own fields (§9, §12): this day's note, the drafter link, and the archive flag.
 *
 * One mutation for both, because both are the same `PATCH`: the archive toggle sends `{ status }`,
 * the form sends only the fields that changed. The server decides permission (creator-or-captain to
 * archive) — this hook does not guess.
 */
export function useUpdateMatchday(slug: string, matchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: MatchdayPatchBody) =>
      unwrap(
        api
          .teams({ slug })
          .matchdays({ matchId })
          .patch(body as never),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...MATCHDAYS_KEY, slug] })
    },
  })
}

/**
 * Delete a matchday (§12). Creator or captain only — and the server answers **403**, not 404, because
 * the row is this team's; the button is simply not rendered for a member who may not.
 */
export function useDeleteMatchday(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (matchId: string) => unwrap(api.teams({ slug }).matchdays({ matchId }).delete()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...MATCHDAYS_KEY, slug] })
    },
  })
}
