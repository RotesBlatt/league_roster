/**
 * Budget for credential attempts per client IP. Five tries a minute still absorbs a typo or two,
 * while capping password guessing at 5/min instead of better-auth's built-in 3 per 10 s (18/min).
 * The window is seconds, matching better-auth's `rateLimit.customRules` shape.
 */
export const CREDENTIAL_ATTEMPTS = { window: 60, max: 5 } as const

/** Paths under `/api/auth` whose rules replace better-auth's defaults. */
export const AUTH_RATE_LIMIT_RULES = {
  '/sign-in/email': CREDENTIAL_ATTEMPTS,
  '/sign-up/email': CREDENTIAL_ATTEMPTS,
}
