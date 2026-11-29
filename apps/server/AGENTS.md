# Server

Effect HTTP API, one module per folder in `src/modules/`: its `index.ts` is its interface, and its `lib/` is hidden from the other modules (ADR 0008). Before changing sign-in, sign-up, Sessions, the attempt limits, or the seed, read `docs/identity.md`; before changing Password Reset, `docs/password-reset.md`; before changing Email Change, `docs/email-change.md`.

## Modules

To add a module, copy `modules/todos`:

1. Add its schemas and `*-api.ts` to `packages/contracts`, and its group to `api.ts`.
2. Write `lib/<name>.ts`: one service, a `Context.Service` whose Layer reads `executor` once and holds the module's queries. No repository: the queries are the module's own. A module of several services, such as `modules/ai-clients`, writes its queries as an Effect (`grantQueries`) that each service's Layer runs: they hold no state, so nothing drifts between them.
3. Write `lib/<name>-handlers.ts`: each handler reads `CurrentUser` and passes it to the service.
4. Export from `index.ts`, the module's interface, its Layer (`TodosModule`, which requires the database) and what other modules call. Nothing imports a module's `lib/` but its own files (`quack/module-boundaries`).
5. Test it through the `Api` in `<name>.test.ts`, beside `index.ts`.
6. Add the module to `ApiHandlers` (`modules/api`), among those `SessionsModule` puts behind `Authentication`. The server, the seed and the tests all take the `Api` from there, whole.

`modules/users` is the other shape to copy: its `Users` service is what the other modules ask of the Users (`register`, `verifyPassword`, `find`...), its Layer apart from the endpoints, since `Authentication` asks it too. Hashing, email uniqueness and Status rules stay inside it. `modules/sessions` is built the same way: `Sessions.layer` apart from `SessionsModule`, the sessions endpoints and the `Authentication` middleware, since Password Reset ends Sessions. `modules/password-reset` holds request and confirm: it asks `Users`, `Sessions`, `LinkTokens` and `Mailer` through their `index.ts`, and has no table of its own. `modules/link-tokens` has no endpoints: `LinkTokens` holds the links sent by email, each used once (`issue`, `redeem`, `pending`, `cancel`), for Password Reset and Email Change. A module that may depend on `users` alone asks the rest through a service it declares and another module provides: `me` answers the pending email of `PendingEmail`, which `modules/email-change` provides (`PendingEmailOfLinks`). `modules/email-change` holds request, confirm and cancel the same way, through `Users`, `LinkTokens` and `Mailer`. `modules/permissions` says what a caller may do and holds no credential: `sessions` and `ai-clients` find the User, then ask it for their `Caller` (`sessionCaller`, the Permissions of their Role; `grantCaller`, those the token, the Grant and the Role all give), and `callAs` and `accessTo` check an endpoint's `RequiredPermission` against it.

A module's seed goes through the `Api`, as a User would: `seedTodos` takes a signed-in client, and `database/seed.ts` signs each dev account up and hands it its client.

- A module reaches another one through its `index.ts`, and identity through the contract (`CurrentUser`, `UserId`).
- A seam, a service with several adapters, stays only where something varies: `Mailer` (SMTP, or memory in tests), the `HttpClient` that fetches the documents of AI Clients, `PendingEmail`. A service with one adapter is no seam: write it as one service, as `Todos` is.
- Only a handler reads `CurrentUser`. It passes the Owner to the service as `ownerId`, and every query filters by it: another Owner's data is not found (404), so the API never tells that it exists.
- A server variable goes in `ServerConfig` (`config.ts`), or `DatabaseConfig` for the database, and in `.env.example`.
- Writes that stand or fall together run in `sql.withTransaction`, those of several modules included: the queries of every module run on the one `SqlClient`, so a call to another module's service inside it joins the transaction. A `SqlError` it fails with is a defect (`Effect.catchIf(isSqlError, Effect.die)`), the module's errors stay.
- A mail goes out through `Mailer` (`modules/mail`), which returns before it is sent and never fails: a failed send is logged and the mail lost. A link in it starts from `ServerConfig.publicOrigin`, never from the request. Tests provide `MailerMemory` and read `SentMails`. Its content comes from a template of `@quack/emails`, which is `.tsx`: Node loads it through `--import @quack/emails/register`, which the `dev` and `start` scripts pass.
- `/health` touches no database, so an outage of Postgres does not get every server restarted.

## MCP

`modules/mcp` is a transport, with no table nor contract group of its own: it serves `/api/mcp` with a tool for each endpoint the contract offers, which calls the `Api` in process as the `McpCaller` of the request, so the Permission check and the Owner rules stay those of the `Api`. A context adds tools through the contract only. The flow, from discovery to a tool call: `docs/ai-clients.md`.

- Only `/api/mcp` reads a bearer token (ADR 0003): `Grants.authenticate` turns it into the `McpCaller`, the Grant's User with the token's Permissions that the Grant and their Role still give (`grantCaller`, `modules/permissions`). Never accept one on `/api`.
- An HTTP middleware answers 401 or 403 before any JSON-RPC; an `McpServer.middleware` provides the `McpCaller`. The tools are built outside the scope of the HTTP middleware (`lib/mcp-endpoint.ts`): inside it, it would also wrap the in-process routes and challenge every call.
- A Grant is one per User and AI Client, in `modules/ai-clients`: its queries hold it and its access and refresh tokens, stored as SHA-256 only. Approving creates or updates it, and revokes its tokens; the token endpoint (`Grants.exchange`) issues its tokens, for a code or a refresh token. A replaced refresh token presented again revokes the Grant; lifetimes: `docs/ai-clients.md`.

## Database

Queries and migrations built by Kysely and run by Effect SQL, tables typed by kysely-codegen (`docs/adr/0007-queries-built-by-kysely-run-by-effect-sql.md`). Which database a worktree uses: README.

- A module's queries copy `modules/todos/lib/todos.ts`: queries of `db` (`database/db.ts`), run by the `execute` its service reads from `executor` (`@quack/effect-kysely/kysely`) when its Layer is built, decoded by `SqlSchema` through a row schema private to the module. Logic that fits in SQL stays there: completing a Todo is one `UPDATE ... RETURNING`.
- `database/db.gen.ts` is generated: after a migration changes the schema, run it on the dev database and `pnpm db:gen`, and commit the file with the migration. CI fails when they disagree. Tables and columns are camelCase in TypeScript, snake_case in Postgres.
- The reset of the seed and the rollback write `sql` templates.
- A `SqlError` is a defect (`Effect.orDie`), except a `UniqueViolation`, mapped to the module's error by the name of its constraint. So name every constraint: `.addUniqueConstraint("users_email_key", ["email"])`.

Migrations (`docs/adr/0002-typescript-migrations-applied-at-startup.md`) live in `database/migrations/`, for every module:

- A migration builds its statements with the `schema` of a `postgres()` of its own, never `db`, and runs them through `executor`: it names tables and columns in snake_case, as Postgres keeps them, so a later change to `db.ts` cannot change what it ran. Copy `0003_create_todos.ts`; `0001_create_users.ts` for an enum, `0006_create_grants.ts` for a `text[]` column.
- Edit a migration until it is merged; after that, add a new one.
- A `down` that cannot honestly undo (data dropped) fails with a message saying why.
- Dev loop: the server applies the migration at startup, `pnpm db:rollback` reverts it, edit, restart, `pnpm db:gen`.
- A branch that changes the schema, a migration edited in place included, sets `DEV_DATABASE=own` in its checkout's `.env` before `pnpm dev`: `pnpm dev` gives a database of its own only to a branch that adds a migration file, and the shared `quack` must keep the schema of `main`.
- `pnpm db:seed` resets the database to the seed. On the shared `quack` database, that wipes it for every worktree.

## Tests

- Tests run on Postgres, never on memory doubles of storage. A vitest `globalSetup` migrates a template database once per run, on the server `TEST_DATABASE_URL` names (CI's), or else on the container of `compose.yaml`, started as `pnpm dev` starts it: `pnpm test` needs Docker. `TestDatabase` (`modules/testing`) clones it with `CREATE DATABASE ... TEMPLATE` each time its Layer is built, and drops the clone on release: provide it to each test for a fresh database. `testDatabaseUrl` gives such a clone by its URL, for what connects by URL, such as `seedDatabase`.
- The `testing` module (`modules/testing/index.ts`) gives `testApi`, the whole `Api` on a fresh database with its mails kept in memory (`SentMails`) and `PUBLIC_URL` at `https://quack.test`, and makes the state no endpoint can make: `aUser({ role?, status?, ... })` stores a User with `knownPassword` (any field of a User may be given), `setStatus(id, status)` changes the Status of one, `signedIn(user, groups)` gives a client of those groups with the User's Session, `aVisitor(groups)` one with none, `makeBrowser` a client of the sessions, password reset and identity endpoints that keeps cookies, `storedSessionsOf(userId)` the Sessions as stored, `setGrantsExpiry(userId, at)` an end to their Grants no endpoint gives, and `mailsTo` and `mailedTokenOf` the mails sent and the token of their link. Tests import it, never a module's `lib/`.
- A flow across requests has a model, an `xstate/fsm` machine, beside the tests of its module: the Grant of an AI Client (`modules/ai-clients/grant-model.ts`), a User's Session, Password Reset and Password Change (`modules/sessions/session-model.ts`), Email Change (`modules/email-change/email-change-model.ts`). Its handler test replays `coveringWalks` (`modules/testing`), which take every transition, against the `Api`, and compares each answer with the model's. A change to a rule of the flow changes its model too.
- A test file sits only at a tested interface: the list, each entry with its reason, is ADR 0008, and `quack/test-placement` refuses any other path. A pure function is tested through the endpoint that uses it, its cases one `it.effect.each`.
- Test handlers through `HttpApiTest`, with no server. It builds the routes of the whole `Api`, so the test provides the whole `Api`: `testApi()` (`modules/testing`), or `testApi({ env, httpClient })` for other limits or a stub of the `HttpClient` that fetches the documents of AI Clients. Copy `modules/todos/todos.test.ts`.
- Test on the assembled `Routes` (`server.test.ts`) what `HttpApiTest` cannot see: the docs, CORS, an endpoint that reads the cookie without declaring `Authentication` (`signOut`), and anything that reads `X-Forwarded-For`.
