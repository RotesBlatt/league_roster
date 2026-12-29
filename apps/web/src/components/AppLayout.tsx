import type { Me } from '@lol/api/schema-types'
import { ActionIcon, AppShell, Avatar, Box, Button, Drawer, Group, Menu, Text } from '@mantine/core'
import {
  IconCalendarEvent,
  IconCalendarWeek,
  IconCards,
  IconLogout,
  IconMenu2,
  IconShieldCog,
  IconSwords,
  IconUser,
  IconUsersGroup,
} from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Outlet, NavLink as RouterNavLink, useLocation, useNavigate } from 'react-router'
import { signOut } from '../api/auth.ts'
import { useMyTeams } from '../api/hooks.ts'
import { currentTeam, teamSlugFromPath } from '../lib/team/route.ts'
import { useIsMobile } from '../lib/ui/mobile.ts'
import { navItems } from '../lib/ui/nav.ts'
import { pageWidthFor } from '../lib/ui/page-container.ts'
import styles from './AppLayout.module.css'
import { Crest } from './layout/Crest.tsx'
import { PageContainer } from './layout/PageContainer.tsx'
import { StatusTag } from './Tags.tsx'
import { TeamEventsProvider } from './TeamEventsProvider.tsx'
import { TeamSwitcher } from './team/TeamSwitcher.tsx'

// §11.3: the command bar is a sticky 60px strip, not the old 56px header
const HEADER_HEIGHT = 60

/** Icons live with the components that render them; `navItems` stays a pure data module. */
const NAV_ICONS: Record<string, React.ReactNode> = {
  roster: <IconUsersGroup size={16} />,
  planner: <IconCalendarWeek size={16} />,
  pools: <IconCards size={16} />,
  matches: <IconCalendarEvent size={16} />,
  stats: <IconSwords size={16} />,
  admin: <IconShieldCog size={16} />,
}

function NavTab({
  to,
  label,
  icon,
  variant = 'header',
  onNavigate,
}: {
  to: string
  label: string
  icon: React.ReactNode
  variant?: 'header' | 'drawer'
  onNavigate?: () => void
}) {
  const base = variant === 'drawer' ? styles.drawerTab : styles.tab
  return (
    <RouterNavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) =>
        isActive
          ? `${base} ${variant === 'drawer' ? styles.drawerTabActive : styles.tabActive}`
          : base
      }
    >
      <span aria-hidden>{icon}</span>
      <span className={styles.tabLabel}>{label}</span>
    </RouterNavLink>
  )
}

export function AppLayout({ me }: { me: Me }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const pathname = useLocation().pathname
  // the URL names both the team and the page column; `me.teamSlug` is only the fallback outside /t/:slug
  const slug = teamSlugFromPath(pathname) ?? me.teamSlug
  const width = pageWidthFor(pathname)
  const base = slug ? `/t/${slug}` : ''
  // the wordmark and the crest monogram name the team in the URL, same source as the switcher
  const teamName = currentTeam(useMyTeams().data ?? [], slug)?.name ?? slug ?? 'Team'
  const isMobile = useIsMobile()
  const [drawerOpened, setDrawerOpened] = useState(false)
  const items = navItems(base, me.role === 'captain')

  // navigating by any means (back button, a link inside the drawer) must not leave it open
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname is the trigger, not a read
  useEffect(() => {
    setDrawerOpened(false)
  }, [pathname])

  // the browser tab names the team the URL names, so each team's tab reads its own name
  useEffect(() => {
    document.title = teamName
  }, [teamName])

  const logout = async () => {
    await signOut()
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  // the avatar menu is the bar's right-hand element on every width
  const avatarMenu = (
    <Group gap="md" wrap="nowrap" className={styles.profile}>
      <Menu position="bottom-end" width={220} withinPortal>
        <Menu.Target>
          <Button variant="subtle" px="xs" aria-label={`Account menu for ${me.name}`}>
            <Group gap="xs">
              <Avatar src={me.image} name={me.name} size="sm" color="brand" />
              <Text size="sm" visibleFrom="xs">
                {me.name}
              </Text>
            </Group>
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>
            <Group justify="space-between" gap="xs">
              <Text size="xs">{me.email}</Text>
              <StatusTag me={me} />
            </Group>
          </Menu.Label>
          <Menu.Divider />
          <Menu.Item
            leftSection={<IconUser size={16} />}
            // the team stays in the URL: bare `/profile` would fall back to the oldest
            // membership and silently switch the shell to another team
            onClick={() => navigate(`${base}/profile`)}
          >
            My profile
          </Menu.Item>
          <Menu.Item leftSection={<IconLogout size={16} />} onClick={logout}>
            Log out
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Group>
  )

  return (
    <AppShell header={{ height: HEADER_HEIGHT }} padding={0}>
      <AppShell.Header className={styles.header}>
        <PageContainer width={width}>
          <Group h={HEADER_HEIGHT} justify="space-between" wrap="nowrap" gap="sm">
            {isMobile ? (
              // mobile bar: burger · team · profile — the burger is the leftmost element and
              // the team name sits centred between it and the avatar
              <>
                <ActionIcon
                  variant="subtle"
                  size="lg"
                  aria-label="Open navigation"
                  aria-expanded={drawerOpened}
                  onClick={() => setDrawerOpened(true)}
                >
                  <IconMenu2 size={20} />
                </ActionIcon>
                <TeamSwitcher me={me} />
                {avatarMenu}
              </>
            ) : (
              <>
                <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                  {/* crest + wordmark: the identity block, linked to the team home (§11.3) */}
                  <RouterNavLink to={base || '/'} end className={styles.wordmark}>
                    <Crest name={teamName} />
                    <span>{teamName}</span>
                  </RouterNavLink>
                  <nav className={styles.nav} aria-label="Main">
                    {items.map((item) => (
                      <NavTab
                        key={item.key}
                        to={item.to}
                        label={item.label}
                        icon={NAV_ICONS[item.key]}
                      />
                    ))}
                  </nav>
                </Group>
                {/* team switcher + avatar menu: the bar's right-hand elements (§11.3) */}
                <Group gap="xs" wrap="nowrap">
                  <TeamSwitcher me={me} />
                  {avatarMenu}
                </Group>
              </>
            )}
          </Group>
        </PageContainer>
      </AppShell.Header>
      <AppShell.Main>
        <TeamEventsProvider />
        <Box py="md">
          <PageContainer width={width}>
            <Outlet />
          </PageContainer>
        </Box>
      </AppShell.Main>

      {/* the mobile nav is a declared pattern, not shrinkage (§5.1): every destination, 44px
          targets, same list the header renders from */}
      <Drawer
        opened={drawerOpened}
        onClose={() => setDrawerOpened(false)}
        position="left"
        title="Menu"
        // as wide as it has to be, with a margin: the panel hugs the nav instead of the
        // default ~75vw, bounded so it never overflows a narrow phone
        styles={{ content: { width: 'fit-content', minWidth: 200, maxWidth: '85vw' } }}
      >
        <nav className={styles.drawerNav}>
          {items.map((item) => (
            <NavTab
              key={item.key}
              to={item.to}
              label={item.label}
              icon={NAV_ICONS[item.key]}
              variant="drawer"
              onNavigate={() => setDrawerOpened(false)}
            />
          ))}
        </nav>
      </Drawer>
    </AppShell>
  )
}
