import { describe, expect, test } from 'bun:test'
import type { Role } from '@lol/shared'
import { ROLES } from '@lol/shared'
import { MantineProvider } from '@mantine/core'
import { fireEvent, render, screen } from '@testing-library/react'
import {
  MainTag,
  RankTags,
  ReResolvedTag,
  RoleTag,
  StatusTag,
  UnreadableTag,
  UnverifiedTag,
} from '../../src/components/Tags.tsx'
import { ROLE_LABELS } from '../../src/lib/labels.ts'

function ui(node: React.ReactNode) {
  return render(<MantineProvider>{node}</MantineProvider>)
}

/**
 * The tag vocabulary replaces the badge pills (ui-rework.md §4). A tag is a shape + a tone, never
 * a fixed-width coloured box: role and rank are plain text facts, "main" is a gold marker, and
 * true states are chips. Only the states that are worth a word render at all.
 */
describe('RoleTag', () => {
  for (const role of ROLES) {
    test(`renders the human label for ${role}`, () => {
      ui(<RoleTag role={role} />)

      expect(screen.getByText(ROLE_LABELS[role])).toBeDefined()
    })
  }

  test('is an inline text fact, not a filled badge and not a fixed-width pill', () => {
    const mid: Role = 'MID'
    const { container } = ui(<RoleTag role={mid} />)

    const tag = screen.getByText(ROLE_LABELS[mid])
    expect(tag.getAttribute('data-shape')).toBe('inline')
    expect(tag.getAttribute('data-tone')).toBe('neutral')
    expect(container.querySelector('[class*="mantine-Badge"]')).toBeNull()
    expect(tag.style.width).toBe('')
  })

  test('shows the position glyph beside the role word, hidden from screen readers', () => {
    const top: Role = 'TOP'
    const { container } = ui(<RoleTag role={top} />)

    const img = container.querySelector('img')
    expect(img?.getAttribute('src')).toContain('position-top.svg')
    expect(img?.getAttribute('alt')).toBe('')
    expect(img?.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  test('a missing position glyph leaves the role word alone, never a broken image', () => {
    const top: Role = 'TOP'
    const { container } = ui(<RoleTag role={top} />)
    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    if (img) fireEvent.error(img)

    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText(ROLE_LABELS[top])).toBeDefined()
  })

  test('an unknown role has no glyph and still reads as its raw code', () => {
    const unknown = 'COACH' as Role
    const { container } = ui(<RoleTag role={unknown} />)

    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('COACH')).toBeDefined()
  })
})

describe('MainTag', () => {
  test('marks the account used for the real games as a gold marker', () => {
    ui(<MainTag />)

    const tag = screen.getByText('main')
    expect(tag.getAttribute('data-shape')).toBe('marker')
    expect(tag.getAttribute('data-tone')).toBe('gold')
    expect(tag.querySelector('[aria-hidden="true"] svg')).not.toBeNull()
  })
})

describe('UnverifiedTag', () => {
  test('an account never checked against Riot is shown as unverified, not as broken', () => {
    ui(<UnverifiedTag verifiedAt={null} />)

    const tag = screen.getByText('unverified')
    expect(tag.getAttribute('data-shape')).toBe('chip')
    expect(tag.querySelector('[aria-hidden="true"] svg')).not.toBeNull()
  })

  test('a checked account carries no tag at all', () => {
    const { container } = ui(<UnverifiedTag verifiedAt={1_700_000_000_000} />)

    expect(screen.queryByText('unverified')).toBeNull()
    expect(container.querySelector('[data-shape]')).toBeNull()
  })
})

describe('ReResolvedTag', () => {
  test('names the day Riot handed back a new puuid', () => {
    ui(<ReResolvedTag reResolvedAt={Date.UTC(2026, 10, 29, 12, 0, 0)} />)

    expect(screen.getByText('re-resolved 29 Nov 2026')).toBeDefined()
  })

  test('an account that was never re-resolved carries no tag', () => {
    const { container } = ui(<ReResolvedTag reResolvedAt={null} />)

    expect(container.querySelector('[data-shape]')).toBeNull()
  })
})

describe('UnreadableTag', () => {
  test('says the account cannot be read, as a danger chip with the fix in its tooltip', () => {
    ui(<UnreadableTag unreadable={true} />)

    const tag = screen.getByText('unreadable')
    expect(tag.getAttribute('data-shape')).toBe('chip')
    expect(tag.getAttribute('data-tone')).toBe('danger')
    expect(screen.getByTitle(/Remove it here and add it again/)).toBeDefined()
  })

  test('a readable account carries no tag', () => {
    const { container } = ui(<UnreadableTag unreadable={false} />)

    expect(container.querySelector('[data-shape]')).toBeNull()
  })
})

describe('StatusTag', () => {
  const me = {
    id: '1',
    name: 'x',
    email: '',
    image: null,
    teamId: null,
    teamSlug: null,
    role: 'member' as const,
    status: null,
  }

  test('shows a team-less account as a muted chip', () => {
    ui(<StatusTag me={me} />)

    const tag = screen.getByText('no team')
    expect(tag.getAttribute('data-shape')).toBe('chip')
    expect(tag.getAttribute('data-tone')).toBe('muted')
  })

  test('shows a disabled account as a danger chip', () => {
    ui(<StatusTag me={{ ...me, status: 'disabled' }} />)

    const tag = screen.getByText('disabled')
    expect(tag.getAttribute('data-shape')).toBe('chip')
    expect(tag.getAttribute('data-tone')).toBe('danger')
    expect(tag.querySelector('[aria-hidden="true"] svg')).not.toBeNull()
  })

  test('an active membership needs no tag at all', () => {
    // "captain" is per team now (the switcher says which), so a role tag next to the account
    // name says nothing. "member" said even less.
    const { container } = ui(<StatusTag me={{ ...me, role: 'captain', status: 'active' }} />)

    expect(container.querySelector('[data-shape]')).toBeNull()
  })

  test('disabled still shows, whatever the role', () => {
    ui(<StatusTag me={{ ...me, role: 'captain', status: 'disabled' }} />)

    expect(screen.queryByText('captain')).toBeNull()
    expect(screen.getByText('disabled')).toBeDefined()
  })
})

describe('RankTags', () => {
  test('says which queue each rank is from, solo first', () => {
    ui(
      <RankTags
        ranks={{
          solo: { tier: 'GOLD', division: 'II', lp: 0 } as never,
          flex: { tier: 'SILVER', division: 'IV', lp: 0 } as never,
          ranked5: { tier: 'PLATINUM', division: 'IV', lp: 96 } as never,
        }}
      />,
    )

    expect(screen.getByText('Solo Gold II')).toBeDefined()
    expect(screen.getByText('Flex Silver IV')).toBeDefined()
    expect(screen.getByText('5v5 Platinum IV')).toBeDefined()
  })

  test('Master+ LP appears next to the emblem only when the row asks for it', () => {
    const ranks = {
      solo: { tier: 'MASTER', division: null, lp: 120 } as never,
      flex: null,
      ranked5: null,
    }
    const { rerender } = ui(<RankTags ranks={ranks} showMasterPlusLp />)
    expect(screen.getByText('Solo Master 120 LP')).toBeDefined()

    rerender(
      <MantineProvider>
        <RankTags ranks={ranks} />
      </MantineProvider>,
    )
    expect(screen.getByText('Solo Master')).toBeDefined()
    expect(screen.queryByText(/120 LP/)).toBeNull()
  })

  test('carries the tier emblem, with the division left in the text', () => {
    const { container } = ui(
      <RankTags
        ranks={{
          solo: { tier: 'GOLD', division: 'II', lp: 0 } as never,
          flex: null,
          ranked5: null,
        }}
      />,
    )

    const img = container.querySelector('img')
    expect(img?.getAttribute('src')).toContain('emblem-gold.png')
    expect(screen.getByText('Solo Gold II')).toBeDefined()
  })

  test('a broken emblem falls back to a tier marker instead of a broken image', () => {
    const { container } = ui(
      <RankTags
        ranks={{
          solo: { tier: 'GOLD', division: 'II', lp: 0 } as never,
          flex: null,
          ranked5: null,
        }}
      />,
    )
    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    if (img) fireEvent.error(img)

    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('[data-emblem-fallback="GOLD"]')).not.toBeNull()
    expect(screen.getByText('Solo Gold II')).toBeDefined()
  })

  test('unranked is a normal state, so nothing renders instead of a grey pill', () => {
    const { container } = ui(<RankTags ranks={{ solo: null, flex: null, ranked5: null }} />)

    expect(container.querySelector('[data-shape]')).toBeNull()
  })
})
