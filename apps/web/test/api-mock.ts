import { mock } from 'bun:test'
import { ApiError, unwrap } from '../src/api/result.ts'

/**
 * One `api.ts` mock for every UI test, because `mock.module` is **process-wide** in bun:
 * whoever registered last wins, so two files each bringing their own factory silently break
 * each other (this happened twice — once on `hooks.ts`, once on `TeamSwitcher.tsx`).
 *
 * The state lives here, in a module both files import, so whichever factory happens to be
 * active reads the same object. Tests set it in `beforeEach`.
 */

export type Result = { data: unknown; error: unknown; status: number }

export const apiState: {
  /** GET /api/me */
  me: Result
  /** GET /api/champions — the champion cache (ids, names, icons, patch state) */
  champions: Result
  /** GET /api/teams/:slug/stats */
  statsList: Result
  /** GET /api/teams/:slug/matches/refresh */
  refreshState: Result
  /** GET /api/teams/:slug/tournaments */
  tournamentList: Result
  /** GET /api/teams/:slug/invites */
  inviteList: Result
  /** GET /api/teams/:slug/members */
  memberList: Result
  /** GET /api/teams — the switcher's list */
  teamList: Result
  /** POST /api/teams */
  createTeam: Result
  /** PATCH /api/teams/:slug */
  renameTeam: Result
  /** GET /api/me/password */
  password: Result
  /** POST /api/me/password */
  passwordSet: Result
  /** the body handed to POST /api/me/password, for assertions */
  sentPassword: unknown
  /** POST /api/invites/claim */
  claimInvite: Result
  /** the code handed to the claim write, for assertions */
  sentClaimCode: string | undefined
  /** GET /api/me/profile */
  profile: Result
  /** PUT /api/me/profile */
  profileSave: Result
  /** PATCH /api/teams/:slug/matches/:matchId/annotation */
  matchNote: Result
  /** GET /api/teams/:slug/matches */
  matchGames: Result
  /** Cursor-keyed GET /matches pages for infinite queries; '' is the first page */
  matchGamesByCursor: Record<string, Result>
  /** the query handed to GET /api/teams/:slug/matches, for assertions */
  sentGamesQuery: unknown | undefined
  /** GET /api/teams/:slug/opponents?q= — opponent suggestions for the new-matchday form */
  opponentSuggestions: Result
  /** the query handed to GET /api/teams/:slug/opponents, for assertions */
  sentOpponentQuery: unknown | undefined
  /** GET /api/teams/:slug/matchdays — the fixture list, with the team's today */
  matchdayList: Result
  /** POST /api/teams/:slug/matchdays */
  matchdayCreate: Result
  /** GET /api/teams/:slug/matchdays/:matchId */
  matchdayDetail: Result
  /** which matchday the detail read last asked for, so "Ansehen" is observable */
  sentMatchdayId: string | undefined
  /** PATCH /api/teams/:slug/matchdays/:matchId/games/:gameId */
  gameSave: Result
  /** the body handed to the game write, for assertions */
  sentGamePatch: { matchId: string; gameId: string; body: unknown } | undefined
  /** POST …/enemy-players/import */
  enemyImport: Result
  /** PATCH …/enemy-players/:playerId */
  enemyPatch: Result
  /** PATCH /api/teams/:slug/matchdays/:matchId */
  matchdayPatch: Result
  /** DELETE /api/teams/:slug/matchdays/:matchId */
  matchdayDelete: Result
  /** the bodies handed to the matchday writes, for assertions */
  sentMatchdayPatch: { matchId: string; body: unknown } | undefined
  sentMatchdayDelete: string | undefined
  /** the bodies handed to the scouting writes, for assertions */
  sentEnemyImport: { matchId: string; body: unknown } | undefined
  sentEnemyPatch: { matchId: string; playerId: string; body: unknown } | undefined
  /** the body handed to POST /api/teams/:slug/matchdays, for assertions */
  sentMatchdayCreate: unknown
  /** the query handed to GET /api/teams/:slug/matchdays, for assertions */
  sentMatchdayQuery: unknown
  /** GET /api/teams/:slug/roster */
  rosterList: Result
  /** POST /api/teams/:slug/roster */
  rosterAdd: Result
  /** PATCH /api/teams/:slug/roster/:id */
  rosterUpdate: Result
  /** DELETE /api/teams/:slug/roster/:id */
  rosterRemove: Result
  /** GET /api/me/riot-accounts */
  riotAccountList: Result
  /** POST /api/me/riot-accounts */
  riotAccountAdd: Result
  /** GET /api/me/riot-accounts/:id/rank-history */
  rankHistory: Result
  /** the account id handed to the rank-history read, for assertions */
  sentRankHistoryId: string | undefined
  /** GET /api/teams/:slug/pools */
  poolsList: Result
  /** PUT /api/pools */
  poolSave: Result
  /** the body handed to PUT /api/pools, for assertions */
  sentPool: unknown
  /** GET /api/teams/:slug/planner */
  planner: Result
  /** PUT /api/teams/:slug/planner/:startsOn */
  plannerSave: Result
  /** GET /api/teams/:slug/planner/template */
  plannerTemplate: Result
  /** PUT /api/teams/:slug/planner/template */
  plannerTemplateSave: Result
  /** POST /api/teams/:slug/planner/skip and /reset */
  plannerSkip: Result
  plannerReset: Result
  /** GET /api/teams/:slug/planner/:startsOn (history, and an opened week) */
  plannerWeek: Result
  /** POST /api/teams/:slug/planner/:startsOn/unlock */
  plannerUnlock: Result
  /** POST /api/teams/:slug/planner/:startsOn/no-practice */
  plannerNoPractice: Result
  /** the bodies handed to the planner writes, for assertions */
  sentPlanner: unknown
  sentPlannerTemplate: unknown
  sentSkip: unknown
  sentReset: unknown
  sentWeekParam: string | undefined
  sentUnlock: { startsOn: string; unlocked: boolean } | undefined
  sentNoPractice: { startsOn: string; noPractice: boolean } | undefined
  /** DELETE /api/me/riot-accounts/:id */
  riotAccountRemove: Result
  /** PUT /api/me/riot-accounts/:id/main */
  riotAccountSwitch: Result
  /** the body handed to POST /api/teams, for assertions */
  sentBody: unknown
  /** the body handed to PATCH /api/teams/:slug, for assertions */
  sentRename: unknown
  /** the body handed to PUT /api/me/profile */
  sentProfile: unknown
  /** the body handed to POST /api/me/riot-accounts */
  sentAccount: unknown
  /** the id handed to a riot-account delete or switch */
  sentAccountId: string | undefined
  /** the bodies handed to the roster writes, for assertions */
  sentRoster: unknown
  sentRosterPatch: unknown
  /** the match note write, for assertions */
  sentMatchNote: { matchId: string; body: unknown } | undefined
  /** how often each GET was called, so cache behaviour is observable */
  calls: {
    profileGet: number
    riotAccountsGet: number
    rankHistoryGet: number
    rosterGet: number
    poolsGet: number
    plannerGet: number
    championsGet: number
    gamesGet: number
  }
  /** a never-resolving request, for testing loaders/saving states without a real slow network */
  pending: { me: boolean; poolsSave: boolean }
} = {
  me: { data: null, error: null, status: 200 },
  statsList: { data: { players: [] }, error: null, status: 200 },
  refreshState: {
    data: { refreshable: true, lastRefreshAt: null, lastOutcome: null },
    error: null,
    status: 200,
  },
  tournamentList: { data: { tournaments: [] }, error: null, status: 200 },
  champions: {
    data: {
      patch: null,
      previousPatch: null,
      patchPublishedAt: null,
      fetchedAt: null,
      state: 'empty',
      champions: [],
    },
    error: null,
    status: 200,
  },
  inviteList: { data: [], error: null, status: 200 },
  memberList: { data: [], error: null, status: 200 },
  teamList: { data: [], error: null, status: 200 },
  createTeam: { data: null, error: null, status: 200 },
  renameTeam: { data: null, error: null, status: 200 },
  password: { data: { hasPassword: false }, error: null, status: 200 },
  passwordSet: { data: { hasPassword: true }, error: null, status: 200 },
  sentPassword: undefined,
  claimInvite: {
    data: {
      id: 'claimed',
      name: 'Player',
      email: 'player@example.com',
      image: null,
      teamId: 't1',
      teamSlug: 'alpha',
      role: 'member',
      status: 'active',
    },
    error: null,
    status: 200,
  },
  sentClaimCode: undefined,
  profile: { data: null, error: null, status: 200 },
  profileSave: { data: null, error: null, status: 200 },
  rosterList: { data: [], error: null, status: 200 },
  matchNote: { data: { note: null }, error: null, status: 200 },
  matchGames: {
    data: { games: [], nextCursor: null, scope: 'all' },
    error: null,
    status: 200,
  },
  matchGamesByCursor: {},
  sentGamesQuery: undefined,
  opponentSuggestions: { data: { opponents: [] }, error: null, status: 200 },
  sentOpponentQuery: undefined,
  matchdayList: { data: { today: '2026-12-01', matchdays: [] }, error: null, status: 200 },
  matchdayCreate: { data: { matchdayId: 'md-new' }, error: null, status: 200 },
  matchdayDetail: { data: null, error: null, status: 200 },
  sentMatchdayId: undefined,
  gameSave: { data: { game: {} }, error: null, status: 200 },
  sentGamePatch: undefined,
  enemyImport: { data: { added: 1, kept: 0, ignored: 0, warnings: [] }, error: null, status: 200 },
  enemyPatch: { data: { player: {} }, error: null, status: 200 },
  sentEnemyImport: undefined,
  sentEnemyPatch: undefined,
  matchdayPatch: { data: { matchday: {} }, error: null, status: 200 },
  matchdayDelete: { data: { deleted: true }, error: null, status: 200 },
  sentMatchdayPatch: undefined,
  sentMatchdayDelete: undefined,
  sentMatchdayCreate: undefined,
  sentMatchdayQuery: undefined,
  rosterAdd: { data: { ok: true }, error: null, status: 200 },
  rosterUpdate: { data: { ok: true }, error: null, status: 200 },
  rosterRemove: { data: { ok: true }, error: null, status: 200 },
  riotAccountList: { data: [], error: null, status: 200 },
  riotAccountAdd: { data: null, error: null, status: 200 },
  rankHistory: { data: [], error: null, status: 200 },
  sentRankHistoryId: undefined,
  riotAccountRemove: { data: { ok: true }, error: null, status: 200 },
  riotAccountSwitch: { data: null, error: null, status: 200 },
  poolsList: { data: { people: [] }, error: null, status: 200 },
  poolSave: { data: { version: 1 }, error: null, status: 200 },
  sentPool: undefined,
  planner: { data: null, error: null, status: 200 },
  plannerSave: { data: { ok: true }, error: null, status: 200 },
  plannerTemplate: { data: { days: [] }, error: null, status: 200 },
  plannerTemplateSave: { data: { ok: true }, error: null, status: 200 },
  plannerSkip: { data: { ok: true }, error: null, status: 200 },
  plannerReset: { data: { ok: true }, error: null, status: 200 },
  plannerWeek: { data: null, error: null, status: 200 },
  plannerUnlock: { data: { ok: true }, error: null, status: 200 },
  plannerNoPractice: { data: { ok: true }, error: null, status: 200 },
  sentPlanner: undefined,
  sentPlannerTemplate: undefined,
  sentSkip: undefined,
  sentReset: undefined,
  sentWeekParam: undefined,
  sentUnlock: undefined,
  sentNoPractice: undefined,
  sentBody: undefined,
  sentRename: undefined,
  sentProfile: undefined,
  sentAccount: undefined,
  sentAccountId: undefined,
  sentRoster: undefined,
  sentRosterPatch: undefined,
  sentMatchNote: undefined,
  calls: {
    profileGet: 0,
    riotAccountsGet: 0,
    rankHistoryGet: 0,
    rosterGet: 0,
    poolsGet: 0,
    plannerGet: 0,
    championsGet: 0,
    gamesGet: 0,
  },
  pending: { me: false, poolsSave: false },
}

export function resetApiState() {
  apiState.me = { data: null, error: null, status: 200 }
  apiState.sentClaimCode = undefined
  apiState.password = { data: { hasPassword: false }, error: null, status: 200 }
  apiState.passwordSet = { data: { hasPassword: true }, error: null, status: 200 }
  apiState.sentPassword = undefined
  apiState.statsList = { data: { players: [] }, error: null, status: 200 }
  apiState.refreshState = {
    data: { refreshable: true, lastRefreshAt: null, lastOutcome: null },
    error: null,
    status: 200,
  }
  apiState.tournamentList = { data: { tournaments: [] }, error: null, status: 200 }
  apiState.champions = {
    data: {
      patch: null,
      previousPatch: null,
      patchPublishedAt: null,
      fetchedAt: null,
      state: 'empty',
      champions: [],
    },
    error: null,
    status: 200,
  }
  apiState.inviteList = { data: [], error: null, status: 200 }
  apiState.memberList = { data: [], error: null, status: 200 }
  apiState.teamList = { data: [], error: null, status: 200 }
  apiState.createTeam = { data: null, error: null, status: 200 }
  apiState.renameTeam = { data: null, error: null, status: 200 }
  apiState.profile = { data: null, error: null, status: 200 }
  apiState.profileSave = { data: null, error: null, status: 200 }
  apiState.rosterList = { data: [], error: null, status: 200 }
  apiState.matchNote = { data: { note: null }, error: null, status: 200 }
  apiState.matchGames = {
    data: { games: [], nextCursor: null, scope: 'all' },
    error: null,
    status: 200,
  }
  apiState.matchGamesByCursor = {}
  apiState.sentGamesQuery = undefined
  apiState.opponentSuggestions = { data: { opponents: [] }, error: null, status: 200 }
  apiState.sentOpponentQuery = undefined
  apiState.matchdayList = { data: { today: '2026-12-01', matchdays: [] }, error: null, status: 200 }
  apiState.matchdayCreate = { data: { matchdayId: 'md-new' }, error: null, status: 200 }
  apiState.matchdayDetail = { data: null, error: null, status: 200 }
  apiState.sentMatchdayId = undefined
  apiState.gameSave = { data: { game: {} }, error: null, status: 200 }
  apiState.sentGamePatch = undefined
  apiState.enemyImport = {
    data: { added: 1, kept: 0, ignored: 0, warnings: [] },
    error: null,
    status: 200,
  }
  apiState.enemyPatch = { data: { player: {} }, error: null, status: 200 }
  apiState.sentEnemyImport = undefined
  apiState.sentEnemyPatch = undefined
  apiState.matchdayPatch = { data: { matchday: {} }, error: null, status: 200 }
  apiState.matchdayDelete = { data: { deleted: true }, error: null, status: 200 }
  apiState.sentMatchdayPatch = undefined
  apiState.sentMatchdayDelete = undefined
  apiState.sentMatchdayCreate = undefined
  apiState.sentMatchdayQuery = undefined
  apiState.rosterAdd = { data: { ok: true }, error: null, status: 200 }
  apiState.rosterUpdate = { data: { ok: true }, error: null, status: 200 }
  apiState.rosterRemove = { data: { ok: true }, error: null, status: 200 }
  apiState.riotAccountList = { data: [], error: null, status: 200 }
  apiState.riotAccountAdd = { data: null, error: null, status: 200 }
  apiState.rankHistory = { data: [], error: null, status: 200 }
  apiState.sentRankHistoryId = undefined
  apiState.riotAccountRemove = { data: { ok: true }, error: null, status: 200 }
  apiState.riotAccountSwitch = { data: null, error: null, status: 200 }
  apiState.poolsList = { data: { people: [] }, error: null, status: 200 }
  apiState.poolSave = { data: { version: 1 }, error: null, status: 200 }
  apiState.sentPool = undefined
  apiState.planner = { data: null, error: null, status: 200 }
  apiState.plannerSave = { data: { ok: true }, error: null, status: 200 }
  apiState.plannerTemplate = { data: { days: [] }, error: null, status: 200 }
  apiState.plannerTemplateSave = { data: { ok: true }, error: null, status: 200 }
  apiState.plannerSkip = { data: { ok: true }, error: null, status: 200 }
  apiState.plannerReset = { data: { ok: true }, error: null, status: 200 }
  apiState.plannerWeek = { data: null, error: null, status: 200 }
  apiState.plannerUnlock = { data: { ok: true }, error: null, status: 200 }
  apiState.plannerNoPractice = { data: { ok: true }, error: null, status: 200 }
  apiState.sentPlanner = undefined
  apiState.sentPlannerTemplate = undefined
  apiState.sentSkip = undefined
  apiState.sentReset = undefined
  apiState.sentWeekParam = undefined
  apiState.sentUnlock = undefined
  apiState.sentNoPractice = undefined
  apiState.sentBody = undefined
  apiState.sentRename = undefined
  apiState.sentProfile = undefined
  apiState.sentAccount = undefined
  apiState.sentAccountId = undefined
  apiState.sentRoster = undefined
  apiState.sentRosterPatch = undefined
  apiState.sentMatchNote = undefined
  apiState.calls = {
    profileGet: 0,
    riotAccountsGet: 0,
    rankHistoryGet: 0,
    rosterGet: 0,
    poolsGet: 0,
    plannerGet: 0,
    championsGet: 0,
    gamesGet: 0,
  }
  apiState.pending = { me: false, poolsSave: false }
}

/** Call once per test file, before importing the components under test. */
export function installApiMock() {
  mock.module('../src/api/api.ts', () => ({
    ApiError,
    unwrap,
    api: {
      me: {
        // a pending query is a promise that never settles — no timers, no fake slow network
        get: () =>
          apiState.pending.me ? new Promise<never>(() => {}) : Promise.resolve(apiState.me),
        password: {
          get: () => Promise.resolve(apiState.password),
          post: (body: unknown) => {
            apiState.sentPassword = body
            return Promise.resolve(apiState.passwordSet)
          },
        },
        profile: {
          get: () => {
            apiState.calls.profileGet += 1
            return Promise.resolve(apiState.profile)
          },
          put: (body: unknown) => {
            apiState.sentProfile = body
            return Promise.resolve(apiState.profileSave)
          },
        },
        // same shape as `teams`: callable for the path param, verbs on the collection.
        // The key is Eden's: it keeps the dash from `/riot-accounts`.
        'riot-accounts': Object.assign(
          (params: { id: string }) => ({
            delete: () => {
              apiState.sentAccountId = params.id
              return Promise.resolve(apiState.riotAccountRemove)
            },
            main: {
              put: () => {
                apiState.sentAccountId = params.id
                return Promise.resolve(apiState.riotAccountSwitch)
              },
            },
            'rank-history': {
              get: () => {
                apiState.sentRankHistoryId = params.id
                apiState.calls.rankHistoryGet += 1
                return Promise.resolve(apiState.rankHistory)
              },
            },
          }),
          {
            get: () => {
              apiState.calls.riotAccountsGet += 1
              return Promise.resolve(apiState.riotAccountList)
            },
            post: (body: unknown) => {
              apiState.sentAccount = body
              return Promise.resolve(apiState.riotAccountAdd)
            },
          },
        ),
      },
      // global: the code identifies the team being joined
      invites: {
        claim: {
          post: (body: { code: string }) => {
            apiState.sentClaimCode = body.code
            return Promise.resolve(apiState.claimInvite)
          },
        },
      },
      // global: a pool belongs to the person, so the write names no team
      pools: {
        put: (body: unknown) => {
          apiState.sentPool = body
          // a pending write never settles, so a "saving…" state is observable without timers
          return apiState.pending.poolsSave
            ? new Promise<never>(() => {})
            : Promise.resolve(apiState.poolSave)
        },
      },
      // global reference data: no path params, so plain verbs on the collection
      champions: {
        get: () => {
          apiState.calls.championsGet += 1
          return Promise.resolve(apiState.champions)
        },
      },
      // Eden's `teams` is callable (it takes the path params) *and* carries the collection
      // verbs, so the mock has to be both, or one surface silently stops working
      teams: Object.assign(
        (params: { slug: string }) => ({
          patch: (body: unknown) => {
            apiState.sentRename = { slug: params.slug, body }
            return Promise.resolve(apiState.renameTeam)
          },
          invites: { get: () => Promise.resolve(apiState.inviteList) },
          // same shape again: callable for :id, verbs on the collection
          roster: Object.assign(
            (params: { id: string }) => ({
              patch: (body: unknown) => {
                apiState.sentRosterPatch = { id: params.id, body }
                return Promise.resolve(apiState.rosterUpdate)
              },
              delete: () => {
                apiState.sentRosterPatch = { id: params.id }
                return Promise.resolve(apiState.rosterRemove)
              },
            }),
            {
              get: () => {
                apiState.calls.rosterGet += 1
                return Promise.resolve(apiState.rosterList)
              },
              post: (body: unknown) => {
                apiState.sentRoster = body
                return Promise.resolve(apiState.rosterAdd)
              },
            },
          ),
          members: { get: () => Promise.resolve(apiState.memberList) },
          // callable for :matchId, with verbs on the nested annotation resource — same shape as
          // `roster` and `planner`
          stats: { get: () => Promise.resolve(apiState.statsList) },
          tournaments: { get: () => Promise.resolve(apiState.tournamentList) },
          matches: Object.assign(
            (params: { matchId: string }) => ({
              annotation: {
                patch: (body: unknown) => {
                  apiState.sentMatchNote = { matchId: params.matchId, body }
                  return Promise.resolve(apiState.matchNote)
                },
              },
            }),
            {
              get: (opts?: { query?: unknown }) => {
                apiState.sentGamesQuery = opts?.query
                apiState.calls.gamesGet += 1
                const query = (opts?.query ?? {}) as { cursor?: string }
                const page = apiState.matchGamesByCursor[query.cursor ?? ''] ?? apiState.matchGames
                return Promise.resolve(page)
              },
              refresh: {
                get: () => Promise.resolve(apiState.refreshState),
                post: () => Promise.resolve({ data: { ok: true }, error: null, status: 200 }),
              },
            },
          ),
          opponents: {
            get: (opts?: { query?: unknown }) => {
              apiState.sentOpponentQuery = opts?.query
              return Promise.resolve(apiState.opponentSuggestions)
            },
          },
          // callable for :matchId, verbs on the collection — same shape as roster and planner
          matchdays: Object.assign(
            (params: { matchId: string }) => ({
              get: () => {
                apiState.sentMatchdayId = params.matchId
                return Promise.resolve(apiState.matchdayDetail)
              },
              patch: (body: unknown) => {
                apiState.sentMatchdayPatch = { matchId: params.matchId, body }
                return Promise.resolve(apiState.matchdayPatch)
              },
              delete: () => {
                apiState.sentMatchdayDelete = params.matchId
                return Promise.resolve(apiState.matchdayDelete)
              },
              games: (game: { gameId: string }) => ({
                patch: (body: unknown) => {
                  apiState.sentGamePatch = { matchId: params.matchId, gameId: game.gameId, body }
                  return Promise.resolve(apiState.gameSave)
                },
              }),
              // callable for :playerId, verbs on the collection — same shape as roster
              'enemy-players': Object.assign(
                (player: { playerId: string }) => ({
                  patch: (body: unknown) => {
                    apiState.sentEnemyPatch = {
                      matchId: params.matchId,
                      playerId: player.playerId,
                      body,
                    }
                    return Promise.resolve(apiState.enemyPatch)
                  },
                }),
                {
                  import: {
                    post: (body: unknown) => {
                      apiState.sentEnemyImport = { matchId: params.matchId, body }
                      return Promise.resolve(apiState.enemyImport)
                    },
                  },
                },
              ),
            }),
            {
              get: (options?: { query?: unknown }) => {
                apiState.sentMatchdayQuery = options?.query
                return Promise.resolve(apiState.matchdayList)
              },
              post: (body: unknown) => {
                apiState.sentMatchdayCreate = body
                return Promise.resolve(apiState.matchdayCreate)
              },
            },
          ),
          pools: {
            get: () => {
              apiState.calls.poolsGet += 1
              return Promise.resolve(apiState.poolsList)
            },
          },
          // callable for :startsOn, verbs on the collection — same shape as `roster`
          planner: Object.assign(
            (params: { startsOn: string }) => ({
              get: () => {
                apiState.sentWeekParam = params.startsOn
                return Promise.resolve(apiState.plannerWeek)
              },
              put: (body: unknown) => {
                apiState.sentPlanner = { startsOn: params.startsOn, body }
                return Promise.resolve(apiState.plannerSave)
              },
              unlock: {
                post: (body: unknown) => {
                  apiState.sentUnlock = {
                    startsOn: params.startsOn,
                    unlocked: (body as { unlocked: boolean }).unlocked,
                  }
                  return Promise.resolve(apiState.plannerUnlock)
                },
              },
              'no-practice': {
                post: (body: unknown) => {
                  apiState.sentNoPractice = {
                    startsOn: params.startsOn,
                    noPractice: (body as { noPractice: boolean }).noPractice,
                  }
                  return Promise.resolve(apiState.plannerNoPractice)
                },
              },
            }),
            {
              get: () => {
                apiState.calls.plannerGet += 1
                return Promise.resolve(apiState.planner)
              },
              template: {
                get: () => Promise.resolve(apiState.plannerTemplate),
                put: (body: unknown) => {
                  apiState.sentPlannerTemplate = body
                  return Promise.resolve(apiState.plannerTemplateSave)
                },
              },
              skip: {
                post: (body: unknown) => {
                  apiState.sentSkip = body
                  return Promise.resolve(apiState.plannerSkip)
                },
              },
              reset: {
                post: () => {
                  apiState.sentReset = true
                  return Promise.resolve(apiState.plannerReset)
                },
              },
            },
          ),
        }),
        {
          get: () => Promise.resolve(apiState.teamList),
          post: (body: unknown) => {
            apiState.sentBody = body
            return Promise.resolve(apiState.createTeam)
          },
        },
      ),
    },
  }))
}
