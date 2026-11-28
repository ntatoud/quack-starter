# Identity

The rules of sign-up, sign-in and Sessions (`modules/sessions`) and of the Users (`modules/users`) that their code does not show on its own. The durations are in `modules/sessions/lib/sessions.ts`, the limits in `.env.example`.

## Sessions

- The Session travels in the `session` cookie, `HttpOnly`. Every write of the cookie goes through `SessionCookie` (`modules/sessions/lib/session-cookie.ts`), so it is set and cleared with the same attributes. `COOKIE_SECURE` makes it `Secure`, true unless set.
- A Session expires `sessionLifetime` after its last extension, with no other limit. The `Authentication` middleware extends it when a request finds it under `sessionExtensionThreshold`, and sets the cookie again. When it refuses a request, it clears the cookie.

## Sign-in

- Only a User whose Status lets them (`canSignIn` in `modules/users/lib/users.ts`) signs in. Another one gets `InvalidCredentials` after the check of their password, so the refusal tells nothing to whoever does not know it, and their Session ends at its next request.
- A sign-in records `lastSignInAt`.

## Onboarding

- A User is onboarded once `onboardedAt` is set, whatever their Profile: a Profile filled in for them does not spare them the onboarding.
- `completeOnboarding` sets the name of the Profile, creating it with nothing else filled in, and records `onboardedAt` (`onboarded` in `modules/users/lib/users.ts`). A second one changes the name and keeps the first date.
- Only the web app holds a User who is not onboarded back; the API answers them as any other.

## Password Reset

A link by email to choose a new password: `docs/password-reset.md`.

## Password Change

A signed-in User replaces their password from the settings, proving it with the current one (`PasswordChanges`, `modules/identity/application/password-changes.ts`; `POST /api/me/password`).

- A wrong current password fails with `WrongPassword`. The failures are counted per User as a sign-in counts them per email: taken before the password is checked, and the counter reset by one that succeeds. A Session pins the User, so no counter per address: there is no other email to try from it.
- The new password and the end of the User's other Sessions run in one `Transaction`. The Session that made the change stays, the one of its cookie: whoever held a Session opened with the old password is shut out.
- It mails the `password-changed` notice to the User, with a link to `/forgot-password` in case it was not them.

## Attempt limits

Slow down the guessing of passwords and of OAuth secrets (`makeAttemptLimiter`, `modules/sessions/lib/attempt-limits.ts`). `Sessions.signIn` and `Sessions.signUp` count with the client's address, which the handler reads in `X-Forwarded-For` (`clientIp`); there is no HTTP middleware for it. For the OAuth routes, see `docs/ai-clients.md`.

- It counts the failed sign-ins per email and per address, the sign-ups per address, failed ones included, the Password Resets asked per email and per address, and the failed Password Changes per User. The limits and windows are in `ServerConfig` (`attemptLimits`).
- Past a limit the request fails with `TooManyAttempts` (429) and its `retryAfter` in seconds, before the password is hashed, and the same whether a User has the email or not.
- A window is fixed: it opens at the first attempt counted and starts again from zero when it ends, so nothing locks a User out for good.
- A sign-in is counted as a failure before its password is checked, in one step with the refusal (`take`), so concurrent sign-ins do not all get through. One that succeeds resets the counter of its email and is taken off the counter of its address.
- The counters live in memory, rather than in Effect's `RateLimiter`, which cannot reset a counter. Each service that counts builds its own, `Sessions` for sign-ins and sign-ups.

## Seed

The seed (`database/seed.ts`) stores the Users of `seedUsers` (`modules/users`) and logs their credentials: 100 Users, the same at every run (ids from a seeded faker, dates spread over the two years before the fixed `seedDate` of `database/seed-date.ts`, every Status, some with no Profile or never signed in; onboarded when they have a Profile and signed in), all with the dev password, hashed once. It then signs the `user` and `admin` dev accounts up through the Api, onboards them and fills in their Profile, and gives `admin` its Role through `Users.grantRole`: no endpoint makes the first Admin. The dev accounts are in `@quack/contracts/identity/dev-accounts`, which the sign-in page reads for its one-click sign-in in dev.

The `Api` is called in process, and the client of each dev account goes to the todos module's `seedTodos`, which creates a few Todos and completes some, as a User would: the todos module knows nothing of the seed of Users. The dev accounts, their Sessions and their Todos take the ids and dates of the run. The random Users get no Todos.
