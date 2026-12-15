import type { Me } from '@lol/api/schema-types'
import { AppShell, Avatar, Box, Button, Group, Menu, Text } from '@mantine/core'
import {
  IconCalendarEvent,
  IconCalendarWeek,
  IconCards,
  IconLogout,
  IconShieldCog,
  IconSwords,
  IconUser,
  IconUsersGroup,
} from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { Outlet, NavLink as RouterNavLink, useLocation, useNavigate } from 'react-router'
import { signOut } from '../api/auth.ts'
import { teamSlugFromPath } from '../lib/team/route.ts'
import { pageWidthFor } from '../lib/ui/page-container.ts'
import styles from './AppLayout.module.css'
import { PageContainer } from './layout/PageContainer.tsx'
import { StatusTag } from './Tags.tsx'
import { TeamSwitcher } from './team/TeamSwitcher.tsx'

const HEADER_HEIGHT = 56

function NavTab({ to, label, icon }: { to: string; label: string; icon: React.ReactNode }) {
  return (
    <RouterNavLink
      to={to}
      className={({ isActive }) => (isActive ? `${styles.tab} ${styles.tabActive}` : styles.tab)}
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

  const logout = async () => {
    await signOut()
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  return (
    <AppShell header={{ height: HEADER_HEIGHT }} padding={0}>
      <AppShell.Header>
        <PageContainer width={width}>
          <Group h={HEADER_HEIGHT} justify="space-between" wrap="nowrap" gap="sm">
            <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
              <TeamSwitcher me={me} />
              <nav className={styles.nav} aria-label="Main">
                <NavTab to={`${base}/roster`} label="Roster" icon={<IconUsersGroup size={16} />} />
                <NavTab
                  to={`${base}/planner`}
                  label="Planner"
                  icon={<IconCalendarWeek size={16} />}
                />
                <NavTab to={`${base}/pools`} label="Pools" icon={<IconCards size={16} />} />
                <NavTab
                  to={`${base}/matches`}
                  label="Matches"
                  icon={<IconCalendarEvent size={16} />}
                />
                <NavTab to={`${base}/stats`} label="Stats" icon={<IconSwords size={16} />} />
                {me.role === 'captain' && (
                  <NavTab to={`${base}/admin`} label="Admin" icon={<IconShieldCog size={16} />} />
                )}
              </nav>
            </Group>

            <Group gap="md" wrap="nowrap">
              <Menu position="bottom-end" width={220} withinPortal>
                <Menu.Target>
                  <Button variant="subtle" px="xs">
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
          </Group>
        </PageContainer>
      </AppShell.Header>
      <AppShell.Main>
        <Box py="md">
          <PageContainer width={width}>
            <Outlet />
          </PageContainer>
        </Box>
      </AppShell.Main>
    </AppShell>
  )
}
