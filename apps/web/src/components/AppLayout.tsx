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
import styles from './AppLayout.module.css'
import { StatusBadge } from './Badges.tsx'
import { PatchStatus } from './champions/PatchStatus.tsx'
import { PageContainer } from './layout/PageContainer.tsx'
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
  // the URL names the team; `me.teamSlug` is only the fallback outside /t/:slug (e.g. /new-team)
  const slug = teamSlugFromPath(useLocation().pathname) ?? me.teamSlug
  const base = slug ? `/t/${slug}` : ''

  const logout = async () => {
    await signOut()
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  return (
    <AppShell header={{ height: HEADER_HEIGHT }} padding={0}>
      <AppShell.Header>
        <PageContainer>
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
              {/* which champion labels the pages below are using — one query, shared with them */}
              <PatchStatus />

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
                      <StatusBadge me={me} />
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
          <PageContainer>
            <Outlet />
          </PageContainer>
        </Box>
      </AppShell.Main>
    </AppShell>
  )
}
