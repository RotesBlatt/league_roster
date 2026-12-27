import { Alert, Anchor, Stack, Text, TextInput } from '@mantine/core'
import { IconAlertCircle } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { type SubmitEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { signInWithEmail } from '../../api/auth.ts'
import { authErrorMessage, draftLogin } from '../../lib/auth/form.ts'
import { Button } from '../ui/Button.tsx'

/**
 * Email/password sign-in, shared by `/login` and `/join/:code`. `next` is the already-sanitised
 * destination; navigation happens only after the auth call succeeded and the session query has
 * been refreshed, never just because `?next=` was present.
 */
export function EmailSignInForm({
  next,
  initialError = null,
  forgotHint = false,
}: {
  next: string
  /** e.g. the `account_not_linked` mapping from `?error=` on `/login`. */
  initialError?: string | null
  forgotHint?: boolean
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(initialError || null)
  const [submitting, setSubmitting] = useState(false)

  const signupHref = next === '/' ? '/signup' : `/signup?next=${encodeURIComponent(next)}`

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const drafted = draftLogin({ email, password })
    if (!drafted.ok) {
      setError(drafted.message)
      return
    }

    setError(null)
    setSubmitting(true)
    try {
      const failure = await signInWithEmail(drafted.body)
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
    <form onSubmit={submit} aria-label="Sign in with email and password" noValidate>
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
          label="Password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        <Button type="submit" variant="primary" loading={submitting}>
          Sign in
        </Button>
        <Text size="xs" c="dimmed">
          New here?{' '}
          <Anchor component={Link} to={signupHref} size="xs">
            Create an account
          </Anchor>
        </Text>
        {forgotHint ? (
          <Text size="xs" c="dimmed">
            Forgot your password? Reset isn't available yet — use Continue with Discord if you
            linked it.
          </Text>
        ) : null}
      </Stack>
    </form>
  )
}
