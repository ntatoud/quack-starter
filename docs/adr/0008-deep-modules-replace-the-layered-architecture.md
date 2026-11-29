# 0008: Deep modules replace the layered architecture

Accepted, 2026-11-29. Decided in [#257](https://github.com/ntatoud/quack-starter/issues/257), through [#258](https://github.com/ntatoud/quack-starter/issues/258) to [#264](https://github.com/ntatoud/quack-starter/issues/264); built in [#265](https://github.com/ntatoud/quack-starter/issues/265) to [#284](https://github.com/ntatoud/quack-starter/issues/284).

## Context

Each bounded context of the server was cut into `domain/`, `application/`, `infrastructure/`, `http/` and `testing/` folders, which a lint rule kept apart. A change to one behavior crossed four folders. Every repository was a port with one Postgres adapter, mirrored by a memory adapter for tests, and a suite of port tests kept the two in step. Most tests reached internals (a use case, a pure function, a repository), so a refactor that changed no behavior broke tests. The folders were shallow: their interfaces were nearly as large as what they hid.

## Decision

- A module is a folder, `modules/<name>/` on the server and `features/<name>/` on the web: its `index.ts` is its interface, and `lib/` holds everything else, which no other module imports. Other modules reach it through its `index.ts` only (lint rule `quack/module-boundaries`, in `vp check`). No layer folders.
- Identity is cut into one module per flow, each depending toward `users`: `users`, `sessions`, `link-tokens`, `password-reset`, `email-change`, `ai-clients`, `identity` (Password Change), with `mail`, `mcp`, `system` and `testing` beside them, `permissions`, which says what a caller may do (the Permissions of a Role, what a Grant leaves of them, the check of an endpoint) and holds no credential, and `api`, which assembles the handlers of every module once, in the order their Layers need, for the server, the seed and the tests (`TestApi`). `users` offers intents (`register`, `verifyPassword`, `changePassword`...) and keeps its rules inside. The contract's groups split the same way.
- A seam (a service with several adapters) stays only where something really varies: `Mailer` (SMTP, or memory in tests), the `HttpClient` that fetches the documents of AI Clients, and `PendingEmail`, which lets `sessions` answer the pending email without depending on `email-change`. A module's queries are private to it, in its own service: no repository, no central `Storage`, since Quack has one store.
- The `transaction` module goes: writes that stand or fall together run in `sql.withTransaction`, inside the module that owns them; another module's service called inside it joins the transaction.
- Tests run on Postgres, never on memory doubles. A template database is migrated once per run, and each test gets a clone of it (`TestDatabase`). The `testing` module makes the state no endpoint can (a User with a known password, a Status, an expired Grant), and is the one module allowed into another's `lib/`, only for that.
- Tests are flat, each on a fresh database, and sit only at a tested interface: a test file anywhere else fails `vp check` (lint rule `quack/test-placement`, whose `allow` list in `vite.config.ts` is this list). Each entry, with its reason and its way off the list:

| Tested interface                                                                                             | Why it is tested                                                                                         | Off the list when                                        |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| The `Api` through `HttpApiTest`, beside each server module's `index.ts`                                      | Every module's default: what a client of the server can do                                               | never: it is the rule, the others are exceptions         |
| The assembled `Routes` (`server.test.ts`)                                                                    | What `HttpApiTest` cannot see: the docs, CORS, `.well-known`, the cookie of `signOut`, `X-Forwarded-For` | `HttpApiTest` covers them                                |
| The MCP endpoint (`modules/mcp`)                                                                             | Tools are a second door onto the `Api`, with their own shape (structured content, error results)         | MCP goes, or its tools stop being derived from the `Api` |
| Real adapters at a real seam: `mail`'s SMTP adapter, the AI Client `HttpClient`                              | The `Api` tests swap both, so nothing else reaches them; the `HttpClient` holds the SSRF guards          | an `Api` test runs on the real adapter                   |
| `mail`'s `sendTemplate`                                                                                      | A template that fails to render must not fail its caller, which no endpoint can make happen              | an endpoint can make a template fail                     |
| `testing`'s covering walks                                                                                   | Every flow test trusts that they take each transition of its model                                       | the flow models go                                       |
| Scripts beside the server: `database/` (migrations, rollback, seed), `dev/`                                  | They run outside the `Api`, before it or around it                                                       | they move behind the `Api`, or go                        |
| Web pages, beside each feature's `index.ts`, through the router (`renderApp`)                                | What a User sees and does                                                                                | never: the web's rule                                    |
| Web server-side boundaries: `api-relay`, `fetch-current-user.server`, `frame-ancestors`, the route redirects | They run in the server render, which a page test in the browser does not reach                           | a page test reaches them                                 |
| A package, through its `exports`                                                                             | What its users import                                                                                    | the package goes                                         |
| Each rule of `oxlint-plugin`, as the linter runs it                                                          | A rule is its own interface                                                                              | the rule goes                                            |
| What the lint-config guard of `checks` judges a change to loosen, and the suppressions it finds in a diff    | The guard is the interface; its git side is a thin shell over these two                                  | the guard goes                                           |

- A pure function is tested through the interface that uses it: a table of cases becomes one `it.effect.each` over the endpoint. A table too awkward to drive through the `Api` is a sign the logic wants a module of its own.
- The flows across requests keep their `xstate/fsm` models, replayed against the `Api` on the database.

## Considered options

- **Keep the layers.** Rejected: shallow folders, one change spread across four of them, and tests pinned to the internals.
- **Repositories with one adapter.** Rejected: a seam with a single adapter is indirection that varies nothing. A second store would bring the seam back, in the module that needs it.
- **Memory doubles of storage.** Rejected: they drift from Postgres (constraints, transactions, `RETURNING`) and needed their own suites to stay honest. A clone of a migrated template is fast enough per test.
- **PGlite, one instance per test file** ([#258](https://github.com/ntatoud/quack-starter/issues/258)). Superseded by the Todos prototype: a real Postgres, cloned per test, is the database that runs in production and isolates every test.
- **oxcruise for the boundaries** ([#259](https://github.com/ntatoud/quack-starter/issues/259)). It can express them, but it was a month-old 0.x outside `vp check`. Revisit at its 1.0, or when a rule over the whole graph (cycles between modules) is wanted.

## Consequences

- Adding a test outside the list means changing the `allow` list and this table, with the entry's reason and its way off.
- Older ADRs keep the words of their time: the "repository ports" of [0001](0001-postgres-through-effect-sql-templates.md), the "identity domain" and the "repository" of [0005](0005-required-permission-replaces-require-role.md). Read them as the `users` module and a module's queries.
- The docs and guides speak of modules, interfaces, seams and adapters; "bounded context", "port", "use case" and the layer names are gone.
