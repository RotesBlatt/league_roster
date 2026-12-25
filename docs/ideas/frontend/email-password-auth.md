# Idea — log in with email and password as well as Discord

**Status:** idea, nothing implemented.
**Depends on:** nothing. It sits on better-auth's existing `account.password` column and the user /
account tables already in `apps/api/src/db/schema.ts`.
**Introduces:** `emailAndPassword` enabled in `createAuth`, a `/signup` page, an email/password form
on `/login` and `/join/:code`, a password section in account settings, and a signed-in user's ability
to set a password for the first time.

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
  existing Discord member's address collides at the database.
- Team entry is the invite link `/join/:code` or the "create a team" card on `/login`.
- There is no mail/SMTP infrastructure anywhere in the repo.
- The SPA has `/login` (Discord button, redirects to the team when already signed in) and
  `/join/:code` (signs in with Discord, then claims the invite).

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
password cannot recover in-app; a Discord-linked member can still sign in with Discord. Reset by email
is a later idea, and needs the mail infrastructure this one avoids.

### 3.4 Sign-up form: email, display name, password

Matches what Discord supplies today (name, email, image) minus the avatar. No confirm-password field;
the password rule stays better-auth's default (minimum 8 characters, no complexity requirements).

### 3.5 Post-signup: signed in automatically

Sign-up creates a session immediately. From `/join/:code` the visitor returns there and the invite is
claimed automatically, the same as after Discord sign-in. From anywhere else they land on `/`, which
shows the existing "create a team" card. No second login step.

### 3.6 Screens

- `/login` keeps the Discord button and adds an email/password form plus a link to `/signup`. Already
  signed in still redirects to the team, or shows the create-team card.
- `/signup` asks for email, display name and password, then returns to the origin (`/join/:code` or
  `/`).
- `/join/:code` offers both sign-in options; both come back to the same invite and claim it.
- No tab switcher on `/login`: one form, one link.

### 3.7 Password management in account settings

One section, two shapes:

- Discord-only user: **Set password** (new password only, no current password);
- email/password user: **Change password** (current password + new password).

No email change in v1.

### 3.8 Error messages

The duplicate-email sign-up message names the collision explicitly ("email already registered"), even
though that confirms an account exists. On an invite-gated team app the usability of the message
matters more than hiding account existence.

## 4. The seam

```text
apps/api/src/auth.ts            ← emailAndPassword: { enabled: true }
apps/web/src/api/auth.ts        ← signIn.email / signUp.email / setPassword / changePassword wrappers
apps/web/src/pages/LoginPage.tsx   ← Discord + email/password form + /signup link
apps/web/src/pages/SignupPage.tsx  ← new route /signup
apps/web/src/pages/JoinPage.tsx    ← both options, return to the invite
account settings page/component   ← set/change password
apps/web/test/auth-mock.ts         ← surface kept complete, per its own note
```

No new env vars, no schema migration, no API routes: better-auth's handler already serves
`/api/auth/*`, and the existing session/guard code reads whatever session better-auth creates.

## 5. Verification

1. **API integration (Postgres, throwaway-database harness)**: email/password sign-up creates a user
   and session; sign-in works; wrong password fails; duplicate email (against an existing Discord
   user's email) is rejected; a signed-in Discord-only user can set a password and then log in with
   it; change-password requires the current password.
2. **Web unit tests**: the auth form logic in plain modules (validation, error mapping), pages tested
   through the existing auth mock and api mock: `/login` shows both options, `/signup` submits email +
   name + password, `/join/:code` returns to the invite after sign-up, account settings shows Set
   password vs Change password based on the user's providers.
3. **Manual**: sign up from an invite link and land in the team; Discord user sets a password, signs
   out, signs in with email; duplicate-email signup shows the clear message.

## 6. Slices

| # | Patch | Touches | Notes |
| --- | --- | --- | --- |
| 1 | **API**: enable `emailAndPassword` in `createAuth` + integration tests | `apps/api/src/auth.ts`, `apps/api/test/integration/` | test-first; no route or schema change |
| 2 | **Web**: auth client wrappers, `/login` form, `/signup` page, auth mock + tests | `api/auth.ts`, pages, tests | email/password signup and login usable |
| 3 | **Web**: `/join/:code` offers email/password and returns to the invite | `JoinPage.tsx`, tests | invite flow parity with Discord |
| 4 | **Web**: account settings Set/Change password | settings component, tests | existing Discord users can switch over |

## 7. Open questions

None blocking. Deferred by decision:

1. **Password reset by email** — later idea; needs SMTP, and is the moment to reconsider verification.
2. **Changing login email** — out of scope for v1.
3. **Rate limiting on auth endpoints** — rely on better-auth's built-in behaviour for now; revisit if
   the deployment shows abuse.
