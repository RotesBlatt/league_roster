import { describe, expect, test } from 'bun:test'
import {
  buildEnemyProfileLinks,
  buildMultisearchUrl,
  opggRegion,
  withTimestamp,
} from '../src/links.ts'

/**
 * Third-party URLs (matchdays.md §8.1, §8.3). Every one is written in exactly one place — that is
 * the only defence against a third party changing their path, which they do without notice.
 *
 * Shapes verified 2026-12 (op.gg `llms.txt`, deeplol's own profile URLs):
 *   op.gg    https://op.gg/lol/summoners/{region}/{gameName}-{tagline}
 *   deeplol  https://www.deeplol.gg/summoner/{region}/{gameName}-{tagline}
 * Both take the Riot ID with `-` in place of `#` and `%20` for spaces.
 */
const account = { platform: 'euw1', gameName: 'Chimmi Changa', tagLine: 'POA' }

describe('buildEnemyProfileLinks (§8.1)', () => {
  test('builds both links, with the Riot ID encoded', () => {
    expect(buildEnemyProfileLinks(account)).toEqual({
      opgg: 'https://op.gg/lol/summoners/euw/Chimmi%20Changa-POA',
      deeplol: 'https://www.deeplol.gg/summoner/euw/Chimmi%20Changa-POA',
    })
  })

  test('a `#` or `/` in a name is encoded, not a path separator', () => {
    const links = buildEnemyProfileLinks({ ...account, gameName: 'a#b/c', tagLine: 'x y' })
    expect(links.opgg).toBe('https://op.gg/lol/summoners/euw/a%23b%2Fc-x%20y')
  })

  test('a coach with no account yields no link — not a broken one', () => {
    expect(buildEnemyProfileLinks({ ...account, gameName: null, tagLine: null })).toEqual({
      opgg: null,
      deeplol: null,
    })
  })

  test('an unknown platform yields no link rather than a guessed one (§5.2)', () => {
    expect(buildEnemyProfileLinks({ ...account, platform: 'xx9' })).toEqual({
      opgg: null,
      deeplol: null,
    })
  })

  test('platform codes map to the sites’ region slugs, not to Riot’s host names', () => {
    // `euw1` is our code; `euw` is the one in the path — `euw2` from a pasted link is not either
    expect(opggRegion('euw1')).toBe('euw')
    expect(opggRegion('na1')).toBe('na')
    expect(opggRegion('kr')).toBe('kr')
    expect(opggRegion('eun1')).toBe('eune')
    expect(opggRegion('la1')).toBe('lan')
    expect(opggRegion('la2')).toBe('las')
    expect(opggRegion('oc1')).toBe('oce')
    expect(opggRegion('sg2')).toBe('sg')
    expect(opggRegion('euw2')).toBeNull()
  })
})

describe('withTimestamp (§8.3)', () => {
  test('a YouTube watch link gets `t=`, and its other parameters survive', () => {
    expect(withTimestamp('https://www.youtube.com/watch?v=abc123&list=PL1', 60)).toBe(
      'https://www.youtube.com/watch?v=abc123&list=PL1&t=60',
    )
  })

  test('a short link and a music link are supported hosts too', () => {
    expect(withTimestamp('https://youtu.be/abc123', 90)).toBe('https://youtu.be/abc123?t=90')
    expect(withTimestamp('https://music.youtube.com/watch?v=abc', 5)).toBe(
      'https://music.youtube.com/watch?v=abc&t=5',
    )
  })

  test('an existing `t` is replaced, not appended twice', () => {
    expect(withTimestamp('https://www.youtube.com/watch?v=abc&t=10', 42)).toBe(
      'https://www.youtube.com/watch?v=abc&t=42',
    )
  })

  test('another host is returned unchanged — never mangled to be clever', () => {
    expect(withTimestamp('https://twitch.tv/videos/123?t=1h', 60)).toBe(
      'https://twitch.tv/videos/123?t=1h',
    )
    expect(withTimestamp('not a url', 60)).toBe('not a url')
  })

  test('a nonsense offset leaves the link alone', () => {
    expect(withTimestamp('https://youtu.be/abc', -5)).toBe('https://youtu.be/abc')
    expect(withTimestamp('https://youtu.be/abc', Number.NaN)).toBe('https://youtu.be/abc')
  })

  test('seconds are whole: 90.7 is 90, not a rounded 91', () => {
    expect(withTimestamp('https://youtu.be/abc', 90.7)).toBe('https://youtu.be/abc?t=90')
  })
})

/**
 * Our own team's op.gg multisearch link (§8.1's sibling): one click to see the whole roster.
 *
 * Shape verified 2026-12: `https://www.op.gg/multisearch/{region}?summoners={Name%23TAG,…}`.
 * It is built, not pasted — we own these five Riot IDs — but the region comes from the same
 * `opggRegion` table as the enemy links, so a known platform can never produce a guessed slug.
 */
describe('buildMultisearchUrl', () => {
  const accounts = [
    { gameName: 'Chimmi Changa', tagLine: 'POA' },
    { gameName: 'Ekstase', tagLine: '7575' },
  ]

  test('all accounts in one link, encoded the way op.gg expects', () => {
    expect(buildMultisearchUrl({ platform: 'euw1', accounts })).toBe(
      'https://www.op.gg/multisearch/euw?summoners=Chimmi%20Changa%23POA%2CEkstase%237575',
    )
  })

  test('accounts without a Riot ID are skipped, not sent as blanks', () => {
    expect(
      buildMultisearchUrl({
        platform: 'euw1',
        accounts: [...accounts, { gameName: null, tagLine: null }],
      }),
    ).toBe('https://www.op.gg/multisearch/euw?summoners=Chimmi%20Changa%23POA%2CEkstase%237575')
  })

  test('nothing to search is null, not an empty multisearch page', () => {
    expect(buildMultisearchUrl({ platform: 'euw1', accounts: [] })).toBeNull()
    expect(
      buildMultisearchUrl({ platform: 'euw1', accounts: [{ gameName: null, tagLine: null }] }),
    ).toBeNull()
  })

  test('an unknown platform yields no link rather than a guessed region', () => {
    expect(buildMultisearchUrl({ platform: 'xx9', accounts })).toBeNull()
  })
})
