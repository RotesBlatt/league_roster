import { Alert, Anchor, Center, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconAlertCircle } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { type SubmitEvent, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { signUpWithEmail } from '../api/auth.ts'
import { useMe } from '../api/hooks.ts'
import { AuthPanel } from '../components/layout/AuthPanel.tsx'
import { CreateTeamCard } from '../components/team/CreateTeamCard.tsx'
import { Button } from '../components/ui/Button.tsx'
import { authErrorMessage, draftSignup } from '../lib/auth/form.ts'
import { safeNext } from '../lib/auth/next.ts'

/**
 * Email/password sign-up beside Discord. It creates an account only — joining a team still needs
 * an invite link, which is what `?next=` carries so sign-up from `/join/:code` returns there.
 * A successful sign-up already holds a session, so there is no second login step.
 */
export function SignupPage() {
  const me = useMe()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))

  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const signinHref = next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`

  if (me.data?.teamSlug) return <Navigate to={`/t/${me.data.teamSlug}/roster`} replace />
  if (me.data) {
    return (
      <Center h="100vh" p="md">
        <CreateTeamCard signedInAs={me.data.name} />
      </Center>
    )
  }

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const drafted = draftSignup({ email, name, password })
    if (!drafted.ok) {
      setError(drafted.message)
      return
    }

    setError(null)
    setSubmitting(true)
    try {
      const failure = await signUpWithEmail(drafted.body)
      if (failure) {
        setError(authErrorMessage(failure.code, failure.message))
        return
      }
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      navigate(next, { replace: true })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthPanel>
      <Stack gap="md">
        <Title order={2}>Create your account</Title>
        <Text size="sm" c="dimmed">
          You will need an invite link from a captain to join a team after signing up.
        </Text>
        <form onSubmit={submit} aria-label="Create an account" noValidate>
          <Stack gap="sm">
            {error ? (
              <Alert color="red" icon={<IconAlertCircle size={16} />} role="alert">
                {error}
              </Alert>
            ) : null}
            <TextInput
              label="Email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.currentTarget.value)}
            />
            <TextInput
              label="Display name"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
            />
            <PasswordInput
              label="Password"
              value={password}
              onChange={(event) => setPassword(event.currentTarget.value)}
            />
            <Button type="submit" variant="primary" loading={submitting}>
              Create account
            </Button>
            <Text size="xs" c="dimmed">
              Already have an account?{' '}
              <Anchor component={Link} to={signinHref} size="xs">
                Sign in
              </Anchor>
            </Text>
          </Stack>
        </form>
      </Stack>
    </AuthPanel>
  )
}
