# Idea — log in with email and password as well as Discord

**Status:** done — 2026-12-27, commits `4b863eb`, `364ded3`, `abb7bd6`, `2696641`, `53ff079`,
`e97319c`, `0e72e30`, `7e5c485`, `9eb5357`, `c147ce5`, `bfe0f97`, `08743c1`, `679a320`. Email/password
sits beside Discord end to end: `emailAndPassword` enabled with credential rate rules and the
display-name sign-up hook, guarded `GET`/`POST /api/me/password` (set or change, session revocation
with the replacement cookie forwarded), `/login` and `/signup` with typed `?next=` and the
`account_not_linked` message, both options on `/join/:code`, and the Set/Change password section on
`/profile`.
**Depends on:** nothing. It sits on better-auth's existing `account.password` column and the user /
account tables already in `apps/api/src/db/schema.ts`.
**Introduces:** `emailAndPassword` enabled in `createAuth` with explicit rate rules and a display-name
hook, `GET`/`POST /api/me/password` (set or change, guarded), a `/signup` page, an email/password
form on `/login` and `/join/:code`, and a password section on `/profile`.

## 1. The idea

A member can sign in with **email and password** instead of Discord. Both providers exist side by
side: nobody has to use Discord, and nobody who already uses Discord has to stop.

It is for **new and existing users**:

- a new user signs up with email, display name and password;
- an existing Discord user signs in with Discord and sets a password in account settings, after
  which either sign-in works.

Signing up creates an **account only**. It does not create or join a team: joining still needs an
invite link (`/join/:code`), and creating a team is still offered at `/` afterwards. The invite and
membership rules do not change — only the identity provider does.

## 2. What is true today

- `apps/api/src/auth.ts` configures better-auth with Discord only and explicitly disables passwords:
  `emailAndPassword: { enabled: false }` ("Discord only. No passwords to store.").
- The better-auth core tables are already in the schema; `account.password` exists, so **no migration
  is needed**.
- `user.email` is populated from Discord and is `UNIQUE`, so an email/password signup with an
  existing Discord member's address collides at the database. better-auth lowercases the email on
  signup and sign-in, so case variants do not create a second account.
- Team entry is the invite link `/join/:code` or the "create a team" card on `/login`.
- There is no mail/SMTP infrastructure anywhere in the repo.
- The SPA has `/login` (Discord button, redirects to the team when already signed in) and
  `/join/:code` (signs in with Discord, then claims the invite).
- Facts about the installed better-auth 1.7.31 that shape the plan:
  - `setPassword` is a **server-only** endpoint — it has no HTTP path and is never registered on the
    auth router; only `auth.api.setPassword(...)` can call it. `changePassword` is exposed over HTTP
    but requires the current password, which a Discord-only user does not have.
  - `changePassword` accepts `revokeOtherSessions`; when true it deletes every session, creates a
    fresh one and sets its cookie on the endpoint's own response (so a server-side caller must
    forward that `Set-Cookie`).
  - Rate limiting is enabled only in production, in a per-process memory store: 100 requests per
    10 s per IP by default, with built-in special rules of 3 requests per 10 s for paths starting
    `/sign-in`, `/sign-up`, `/change-password` and `/change-email`.
  - `/sign-up/email` accepts `name` as any string (empty, untrimmed, unbounded).
  - Signing in with Discord when its email matches an existing non-Discord user is **refused** by
    better-auth's default account linking, because the local user's `emailVerified` is false; the
    callback lands on the error URL with `error=account_not_linked`.

## 3. Decisions

### 3.1 Email collision with an existing Discord account

Reject the sign-up with a clear message: this email is already registered — sign in with Discord and
set a password from your account. **No auto-linking on matching email.**

Auto-linking would treat "controls the email" as proof of ownership, and there is no verification to
back that up. The explicit path — sign in with Discord, then set a password — proves ownership
because the signed-in session is the Discord-proven identity. One user per email stays a database
fact.

### 3.2 Email verification: off

No verification on sign-up. It would mean adding SMTP configuration, a sending provider and a
verify-email screen to close a spoofing edge case on an invite-gated app. If password reset by email
is ever added, that is the natural moment to turn verification on.

### 3.3 Forgotten passwords: no reset in v1

No self-service reset and no captain-assisted reset. An email/password-only member who forgets their
password cannot recover in-app; a Discord-linked member can still sign in with Discord. `/login`
carries one dimmed hint under the form saying reset is not available yet and to use Discord if it is
linked. Reset by email is a later idea, and needs the mail infrastructure this one avoids.

### 3.4 Sign-up form: email, display name, password

Matches what Discord supplies today (name, email, image) minus the avatar. No confirm-password field:
with no password reset in v1 the safeguard against a typo is a show/hide password toggle on the
password inputs, not a second field. The password rule stays better-auth's default length (minimum
8, maximum 128, no complexity requirements) and is mirrored by the signup/login form validation so
both sides agree.

The display name follows the app's canonical profile rule (`DISPLAY_NAME_MAX` in
`packages/shared/src/profile.ts`): trimmed, non-empty, at most 40 characters. It is validated in a
plain web form module **and** enforced server-side by a better-auth
`databaseHooks.user.create.before` hook, so a direct POST to `/api/auth/sign-up/email` cannot store a
name the app's own profile rule would reject.

### 3.5 Post-signup: signed in automatically

Sign-up creates a session immediately. From `/join/:code` the visitor returns there and the invite is
claimed automatically, the same as after Discord sign-in. From anywhere else they land on `/`, which
shows the existing "create a team" card. No second login step.

### 3.6 Screens

- `/login` keeps the Discord button and adds an email/password form plus a link to `/signup` and the
  dimmed forgotten-password hint. Already signed in still redirects to the team, or shows the
  create-team card.
- `/signup` asks for email, display name and password, then returns to `?next=` (default `/`).
- `/join/:code` offers both sign-in options; both come back to the same invite and claim it.
- No tab switcher on `/login`: one form, one link.

**Return destination:** email/password calls do not redirect server-side the way Discord's
`callbackURL` does, so the destination travels as `?next=` on `/login` and `/signup` (default `/`,
e.g. `/join/abc` links to `/signup?next=/join/abc`). It is accepted only as a single-slash
app-relative path (no `//host`, no absolute URL), in a pure helper the pages and the Discord
`callbackURL` both use. Navigation to `next` happens **only after the sign-in/sign-up call succeeded
and a session exists** — never just because the query parameter is present.

### 3.7 Password management in account settings

One section on `/profile` only (`PasswordSection`, below `AccountsSection`), not shared with
`/welcome` — a new member should not be asked about a password while completing their profile. Two
shapes:

- no password yet (Discord-only user): **Set password** (new password only, no current password);
- password exists: **Change password** (current password + new password).

The section learns its shape from `GET /api/me/password`. Changing a password **revokes other
sessions** (the current browser stays signed in, via the forwarded session cookie). No email change
in v1.

### 3.8 Error messages

The duplicate-email sign-up message names the collision explicitly ("email already registered"), even
though that confirms an account exists. On an invite-gated team app the usability of the message
matters more than hiding account existence.

A Discord login whose email matches an existing email/password account is refused by better-auth's
default linking (the local email is unverified). `/login` maps `?error=account_not_linked` to a clear
"this email is already registered — sign in with email and password instead" message.

### 3.9 No auto-linking until email verification exists

Deferred to a later idea: once email verification lands, decide whether a Discord login with a
verified matching email may link to an existing email/password account (and whether the old password
is cleared as part of the link). With unverified local emails today, implicit linking would let
someone pre-register a victim's email with a password they know and keep that password after the
victim later signs in with Discord.

### 3.10 Rate limiting on auth endpoints

Explicit `rateLimit.customRules` for `/sign-in/email` and `/sign-up/email` (5 requests per 60 s per
IP, in `apps/api/src/lib/auth-rate-limit.ts`), overriding better-auth's built-in 3 per 10 s on those
paths — stricter over a minute (5 vs 18) and five tries instead of three for a typo. The rules live
in a plain module (`apps/api/src/lib/auth-rate-limit.ts`); the limiter itself is integration-tested
with an enabled test context. Still the in-memory store (single API container in docker-compose), so it is
a speed bump rather than a distributed limiter; acceptable for an invite-gated app and revisit if
the deployment shows abuse.

## 4. The seam

```text
apps/api/src/auth.ts                 ← emailAndPassword: { enabled: true }, rateLimit.customRules,
                                        databaseHooks.user.create.before (display-name rule)
apps/api/src/routes/me.ts            ← GET/POST /api/me/password ({ auth: true } guard):
                                        set via auth.api.setPassword, change via
                                        auth.api.changePassword (revokeOtherSessions + forward
                                        Set-Cookie)
apps/api/test/integration/           ← throwaway-database tests for all of the above
apps/web/src/api/auth.ts             ← signIn.email / signUp.email wrappers + get/set/change password
                                        wrappers via the Eden API (never better-auth account endpoints)
apps/web/src/lib/auth/               ← plain modules: form validation, error-code → message mapping,
                                        ?next= sanitising, hasPassword shape selection
apps/web/src/pages/LoginPage.tsx     ← Discord + email/password form + /signup link + error mapping
apps/web/src/pages/SignupPage.tsx    ← new route /signup
apps/web/src/pages/JoinPage.tsx      ← both options, return to the invite via ?next=
apps/web/src/components/profile/PasswordSection.tsx ← Set/Change password, on /profile only
apps/web/test/auth-mock.ts           ← surface kept complete, per its own note
```

No new env vars, no schema migration. The auth handler already serves `/api/auth/*`, and the existing
session/guard code reads whatever session better-auth creates. The one addition to the API surface is
the guarded `/api/me/password` pair.

## 5. Verification

1. **API integration (Postgres, throwaway-database harness)**: email/password sign-up creates a user
   and session; sign-in works; wrong password fails; duplicate email (against an existing Discord
   user's email) is rejected; sign-up rejects a blank or overlong display name; a signed-in
   Discord-only user can set a password and then log in with it; `GET /api/me/password` flips from
   false to true; change-password requires the current password and revokes other sessions while the
   current cookie still works; the password routes answer 401 when signed out.
2. **Web unit tests**: plain modules (validation, error mapping, `?next=` sanitising); pages through
   the existing auth mock and api mock: `/login` shows both options and maps `account_not_linked`,
   `/signup` submits email + name + password and returns to `next`, `/join/:code` returns to the
   invite after sign-up, `/profile` shows Set password vs Change password based on `hasPassword`.
3. **Manual**: sign up from an invite link and land in the team; Discord user sets a password, signs
   out, signs in with email; duplicate-email signup shows the clear message.

## 6. Slices

| # | Patch | Touches | Notes |
| --- | --- | --- | --- |
| 1 | **Doc**: record the corrected seam and decisions | `docs/ideas/frontend/email-password-auth.md` | this revision |
| 2 | **API**: enable `emailAndPassword`, rate rules, display-name hook, `GET`/`POST /api/me/password` + integration tests | `apps/api/src/auth.ts`, routes, `apps/api/test/integration/` | test-first; no schema change |
| 3 | **Web**: auth client wrappers, validation/error/next modules, `/login` form, `/signup` page, auth mock + tests | `api/auth.ts`, `lib/auth/`, pages, tests | email/password signup and login usable |
| 4 | **Web**: `/join/:code` offers email/password and returns to the invite | `JoinPage.tsx`, tests | invite flow parity with Discord |
| 5 | **Web**: `PasswordSection` on `/profile` | profile component, tests | existing Discord users can switch over |

## 7. Decided while implementing

- **Set-password needed its own route**: better-auth's `setPassword` is server-only, so
  `POST /api/me/password` calls `auth.api.setPassword` or `auth.api.changePassword` server-side;
  `GET /api/me/password → { hasPassword }` picks the form. A set on an existing password without
  `currentPassword` answers 422 `CURRENT_PASSWORD_REQUIRED`.
- **Change revokes other sessions** and the route forwards better-auth's replacement `Set-Cookie`
  so the current browser stays signed in — covered by integration tests.
- **Rate-limit fact correction**: better-auth built-in rules are 3 attempts per 10 s on
  `/sign-in*` and `/sign-up*`; the explicit 5 per 60 s rule overrides them (stricter per minute,
  friendlier to a typo). Enabled in production only.
- **The display-name rule was unified**: shared `normalizeDisplayName` in
  `packages/shared/src/profile.ts`, used by `missingProfileFields`, the API's `normalizeProfileInput`
  and sign-up hook, and the web `draftProfile`.
- **No auto-linking** on a Discord login whose email matches a password account; the OAuth redirect's
  lowercase `account_not_linked` code is mapped to a clear message on `/login` (mapping upper-cases
  codes, since API errors arrive upper-case).
- **No confirm-password field**: a show/hide toggle (Mantine `PasswordInput`) on the sign-up, sign-in
  and profile password fields is the typo safeguard, since there is no reset in v1 (§3.4).
- **Login is the primary action** on `/login` and `/join/:code`; Discord is the ghost button below
  the divider. On `/profile` the password button is ghost so "Add account" stays the one primary.
- **`ApiError` carries the API error `code`** (`apps/web/src/api/result.ts`) so the password section
  maps `INVALID_PASSWORD`, `PASSWORD_TOO_SHORT` etc. through `authErrorMessage`.

## 8. Open questions

None blocking. Deferred by decision:

1. **Password reset by email** — later idea; needs SMTP, and is the moment to reconsider verification.
2. **Auto-linking Discord on matching email** — later idea, after email verification (§3.9).
3. **Changing login email** — out of scope for v1.
4. **Distributed rate limiting / abuse monitoring** — revisit if the deployment shows abuse.
