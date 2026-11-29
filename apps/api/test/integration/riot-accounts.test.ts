import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { accountSyncs, riotAccounts } from '../../src/db/schema.ts'
import { loadTeamAccounts } from '../../src/lib/match-read.ts'
import { createFakeRiotClient } from '../../src/riot/client.ts'
import {
  addMembership,
  createSessionCookie,
  createTestApp,
  createTestContext,
  createUser,
  seedTeam,
  type TestContext,
  type TestServer,
} from './helpers.ts'

/**
 * `/api/me/riot-accounts` — a player's League accounts (player-profiles.md §3).
 *
 * The rules that are not obvious CRUD:
 *  - the **first** account becomes main; later ones do not;
 *  - deleting the main **promotes** the oldest remaining account, so "has accounts" never means
 *    "has no main" for the roster join later;
 *  - a duplicate Riot ID is a 409 sentence, not a 500 from the unique index;
 *  - another user's account id answers 404 (never 403 — it must not confirm existence).
 */
let ctx: TestContext
let server: TestServer
let call: TestServer['call']
let cookie: string
let otherCookie: string

type Account = {
  id: string
  gameName: string
  tagLine: string
  isMain: boolean
  verifiedAt: unknown
  unreadable: boolean
}

const accounts = async (who = cookie) =>
  (await (await call('/api/me/riot-accounts', { cookie: who })).json()) as Account[]

/** The first account, failing loudly if the fixture is not what the test expects. */
async function firstAccount(who = cookie): Promise<Account> {
  const [first] = await accounts(who)
  if (!first) throw new Error('expected at least one account')
  return first
}

async function twoAccounts(): Promise<[Account, Account]> {
  const [first, second] = await accounts()
  if (!first || !second) throw new Error('expected two accounts')
  return [first, second]
}

const add = (body: unknown, who = cookie) =>
  call('/api/me/riot-accounts', { method: 'POST', body, cookie: who })

const remove = (id: string, who = cookie) =>
  call(`/api/me/riot-accounts/${id}`, { method: 'DELETE', cookie: who })

beforeAll(async () => {
  ctx = await createTestContext()
  // `echo` resolves every Riot ID it is asked for, so each add is a distinct verified account
  server = createTestApp(ctx, {
    riot: createFakeRiotClient({
      account: 'echo',
      summoner: { body: { summonerLevel: 100, profileIconId: 1 } },
      league: { body: [] },
    }),
  })
  call = server.call

  cookie = await createSessionCookie(ctx, await createUser(ctx, { name: 'Julius' }))
  otherCookie = await createSessionCookie(ctx, await createUser(ctx, { name: 'Other' }))
})

afterAll(async () => {
  server.close()
  await ctx.drop()
})

describe('GET /api/me/riot-accounts', () => {
  test('is closed to anonymous callers', async () => {
    expect((await call('/api/me/riot-accounts')).status).toBe(401)
  })

  test('is an empty list before anything was added — not a 404', async () => {
    expect(await accounts()).toEqual([])
  })
})

describe('POST /api/me/riot-accounts', () => {
  test('is closed to anonymous callers', async () => {
    expect((await add({ gameName: 'Hide on bush', tagLine: 'EUW' }, '')).status).toBe(401)
  })

  test('the first account becomes main, with what Riot answered', async () => {
    const response = await add({ gameName: '  Hide on bush ', tagLine: 'EUW' })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      gameName: 'Hide on bush',
      tagLine: 'EUW',
      isMain: true,
      summonerLevel: 100,
      verifiedAt: expect.any(Number),
    })
  })

  test('a second account is not main', async () => {
    expect((await add({ gameName: 'Smurf', tagLine: 'EUW' })).status).toBe(200)

    expect((await accounts()).map((account) => account.isMain)).toEqual([true, false])
  })

  test('a duplicate Riot ID is a conflict, not a database 500', async () => {
    const response = await add({ gameName: 'Smurf', tagLine: 'EUW' })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ message: expect.stringContaining('already') })
  })

  test('a missing half of the Riot ID is a field error', async () => {
    const response = await add({ gameName: 'Nameless', tagLine: '   ' })

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ details: [{ path: 'tagLine' }] })
  })

  test('the same Riot ID may be added by a different player', async () => {
    expect((await add({ gameName: 'Smurf', tagLine: 'EUW' }, otherCookie)).status).toBe(200)
  })

  test('one player’s list contains only their own accounts', async () => {
    expect((await accounts(otherCookie)).map((account) => account.gameName)).toEqual(['Smurf'])
  })
})

describe('GET /api/me/riot-accounts — an account Riot can no longer read', () => {
  test('a stored bad_request is surfaced as unreadable, so the page can say "re-add it"', async () => {
    const account = await firstAccount()
    await ctx.db
      .insert(accountSyncs)
      .values({ riotAccountId: account.id, lastError: 'bad_request', consecutiveFailures: 1 })
      .onConflictDoUpdate({
        target: accountSyncs.riotAccountId,
        set: { lastError: 'bad_request', consecutiveFailures: 1 },
      })

    const [row] = await accounts()
    expect(row?.id).toBe(account.id)
    // verified once, unreadable now: the UI must not conflate the two
    expect(row?.unreadable).toBe(true)
  })
})

describe('PUT /api/me/riot-accounts/:id/main', () => {
  const setMain = (id: string, who = cookie) =>
    call(`/api/me/riot-accounts/${id}/main`, { method: 'PUT', cookie: who })

  test('is closed to anonymous callers', async () => {
    const [, second] = await twoAccounts()
    expect((await setMain(second.id, '')).status).toBe(401)
  })

  test('switching makes the target the one and only main', async () => {
    const [wasMain, target] = await twoAccounts()

    const response = await setMain(target.id)

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ id: target.id, isMain: true })

    const list = await accounts()
    expect(list.filter((account) => account.isMain).map((account) => account.id)).toEqual([
      target.id,
    ])
    // the old main is still there, just no longer main
    expect(list.map((account) => account.id)).toContain(wasMain.id)
  })

  test('switching to the account that is already main is a harmless no-op', async () => {
    const main = await firstAccount()

    expect((await setMain(main.id)).status).toBe(200)
    expect(
      (await accounts()).filter((account) => account.isMain).map((account) => account.id),
    ).toEqual([main.id])
  })

  test('another player’s account cannot be taken over: 404, and their main is untouched', async () => {
    const theirs = (await accounts(otherCookie))[0]
    if (!theirs) throw new Error('expected the other player to have an account')

    expect((await setMain(theirs.id)).status).toBe(404)
    expect((await accounts(otherCookie)).map((account) => account.isMain)).toEqual([true])
  })

  test('an id that never existed answers 404', async () => {
    expect((await setMain(crypto.randomUUID())).status).toBe(404)
  })

  test('switch back, so later tests start from the first account as main', async () => {
    const [currentMain, other] = await twoAccounts()
    expect((await setMain(other.id)).status).toBe(200)
    expect((await accounts())[0]?.id).toBe(other.id)
    expect(currentMain.id).not.toBe(other.id)
  })
})

describe('DELETE /api/me/riot-accounts/:id', () => {
  test('is closed to anonymous callers', async () => {
    expect((await remove((await firstAccount()).id, '')).status).toBe(401)
  })

  test('another player’s account id answers 404, not 403', async () => {
    expect((await remove((await firstAccount()).id, otherCookie)).status).toBe(404)
  })

  test('deleting the main promotes the oldest remaining account', async () => {
    const [main, smurf] = await twoAccounts()

    expect((await remove(main.id)).status).toBe(200)

    const left = await accounts()
    expect(left.map((account) => account.gameName)).toEqual([smurf.gameName])
    expect(left[0]?.isMain).toBe(true)
  })

  test('deleting the last account leaves an empty list, not an error', async () => {
    for (const account of await accounts()) {
      expect((await remove(account.id)).status).toBe(200)
    }

    expect(await accounts()).toEqual([])
  })

  test('an id that never existed answers 404', async () => {
    expect((await remove(crypto.randomUUID())).status).toBe(404)
  })
})

/**
 * Removing an account **archives** it (match-history.md §5.6). The row is the join that makes 300
 * stored games say *who* played them, so deleting it would turn a retirement into a data loss that
 * cannot be undone: `match_participant` holds the puuid, and only `riot_account` says whose it is.
 */
describe('removing an account archives it', () => {
  const rowOf = async (id: string) =>
    (await ctx.db.select().from(riotAccounts).where(eq(riotAccounts.id, id)))[0]

  test('the row survives with archivedAt set, instead of being deleted', async () => {
    await add({ gameName: 'Archive Me', tagLine: 'EUW' })
    const account = await firstAccount()

    expect((await remove(account.id)).status).toBe(200)

    const row = await rowOf(account.id)
    expect(row).not.toBeUndefined()
    expect(row?.archivedAt).toBeInstanceOf(Date)
    // and it is no longer main, so the partial unique index is free for a successor
    expect(row?.isMain).toBe(false)
  })

  test('an archived account is gone from the list a player sees', async () => {
    expect(await accounts()).toEqual([])
  })

  test('the same Riot ID can be added again — archiving must not burn the label', async () => {
    const response = await add({ gameName: 'Archive Me', tagLine: 'EUW' })

    expect(response.status).toBe(200)
    const readded = await firstAccount()
    expect(readded.gameName).toBe('Archive Me')
    expect(readded.isMain).toBe(true)
  })

  test('adding the first account when only an archived one exists still makes it main', async () => {
    // the count that decides "first account" must ignore the archive, or a player ends up with
    // accounts and no main — which the roster join reads as "has no account"
    const only = await firstAccount()
    expect((await remove(only.id)).status).toBe(200)

    expect((await add({ gameName: 'Brand New', tagLine: 'EUW' })).status).toBe(200)

    const readded = await firstAccount()
    expect(readded.isMain).toBe(true)
  })

  test('an archived account cannot be made main — it answers 404 like any other missing id', async () => {
    const current = await firstAccount()
    expect((await remove(current.id)).status).toBe(200)

    const response = await call(`/api/me/riot-accounts/${current.id}/main`, {
      method: 'PUT',
      cookie,
    })
    expect(response.status).toBe(404)
  })

  test('its stored games still say who played them — the whole point of §5.6', async () => {
    // the previous test archived the only account, so this one brings its own
    await add({ gameName: 'Historic', tagLine: 'EUW' })
    const account = await firstAccount()
    const row = await rowOf(account.id)
    if (row === undefined) throw new Error('expected the account row')

    const userId = row.userId
    const teamId = await seedTeam(ctx, { createdBy: userId })
    await addMembership(ctx, { teamId, userId })

    expect((await remove(account.id)).status).toBe(200)

    const team = await loadTeamAccounts(ctx.db, teamId)
    // attribution is a join that ignores the archive: the games are still readable and named
    expect(team.puuids).toContain(row.puuid)
    expect(team.accounts.map((entry) => entry.userId)).toContain(userId)
  })
})
