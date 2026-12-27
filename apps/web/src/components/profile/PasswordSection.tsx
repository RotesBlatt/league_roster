import { Alert, PasswordInput, Stack, Text } from '@mantine/core'
import { IconAlertCircle } from '@tabler/icons-react'
import { type SubmitEvent, useState } from 'react'
import { usePasswordStatus, useSavePassword } from '../../api/hooks.ts'
import { ApiError } from '../../api/result.ts'
import { authErrorMessage, draftPasswordChange, draftPasswordSet } from '../../lib/auth/form.ts'
import { Button } from '../ui/Button.tsx'
import { SectionPanel } from '../ui/SectionPanel.tsx'

/**
 * Login credentials on `/profile` only. Two shapes from one read: a Discord-only user sets a first
 * password (no current password to ask for), a user with one changes it (current password proves
 * ownership). The API decides which shape the POST means; this form just picks the fields.
 */
export function PasswordSection() {
  const status = usePasswordStatus()
  const save = useSavePassword()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  if (status.isPending) {
    return (
      <SectionPanel label="Password">
        <Text size="sm" c="dimmed">
          Loading…
        </Text>
      </SectionPanel>
    )
  }
  if (status.isError) {
    return (
      <SectionPanel label="Password">
        <Alert color="red" icon={<IconAlertCircle size={16} />} role="alert">
          {status.error.message}
        </Alert>
      </SectionPanel>
    )
  }

  const hasPassword = status.data.hasPassword

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const drafted = hasPassword
      ? draftPasswordChange({ currentPassword, newPassword })
      : draftPasswordSet({ newPassword })
    if (!drafted.ok) {
      setSaved(null)
      setError(drafted.message)
      return
    }

    setError(null)
    setSaved(null)
    save.mutate(drafted.body, {
      onSuccess: () => {
        setCurrentPassword('')
        setNewPassword('')
        setSaved(
          hasPassword
            ? 'Password updated.'
            : 'Password saved. You can now sign in with email and password.',
        )
      },
      onError: (caught: Error) => {
        setError(
          authErrorMessage(caught instanceof ApiError ? caught.code : undefined, caught.message),
        )
      },
    })
  }

  return (
    <SectionPanel label="Password">
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {hasPassword
            ? 'You can sign in with email and password. Changing it signs out your other devices.'
            : 'You currently sign in with Discord. Set a password to also sign in with email and password.'}
        </Text>
        <form onSubmit={submit} aria-label="Password" noValidate>
          <Stack gap="sm">
            {error ? (
              <Alert color="red" icon={<IconAlertCircle size={16} />} role="alert">
                {error}
              </Alert>
            ) : null}
            {saved ? (
              <Text size="sm" c="green.4" role="status">
                {saved}
              </Text>
            ) : null}
            {hasPassword ? (
              <PasswordInput
                label="Current password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.currentTarget.value)}
              />
            ) : null}
            <PasswordInput
              label="New password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.currentTarget.value)}
            />
            <Button type="submit" loading={save.isPending}>
              {hasPassword ? 'Change password' : 'Set password'}
            </Button>
          </Stack>
        </form>
      </Stack>
    </SectionPanel>
  )
}
