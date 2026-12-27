import { Stack } from '@mantine/core'
import { AccountsSection } from '../components/profile/AccountsSection.tsx'
import { PasswordSection } from '../components/profile/PasswordSection.tsx'
import { ProfileSection } from '../components/profile/ProfileSection.tsx'
import { PageHeader } from '../components/ui/PageHeader.tsx'
import { PAGE_WIDTHS } from '../lib/ui/page-container.ts'

/**
 * The player's own page: edit what `/welcome` asked for the first time, any time.
 * The sections are shared with the first-login page — one form, two entry points.
 */
export function ProfilePage() {
  return (
    <Stack gap="lg" style={{ maxWidth: PAGE_WIDTHS.default }} mx="auto" w="100%">
      <PageHeader
        title="My profile"
        meta="This is yours — the roster shows it, so edit it here and nowhere else."
      />

      <ProfileSection />
      <AccountsSection />
      <PasswordSection />
    </Stack>
  )
}
