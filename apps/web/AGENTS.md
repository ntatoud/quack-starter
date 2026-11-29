# Web

TanStack Start app. It depends on `@quack/contracts`, never on the server.

## Routes and pages

- A route file in `routes/` declares its route (`createFileRoute`, `beforeLoad`, `head`, `validateSearch`) and names its components. Every component lives in a feature, `features/<name>/`, the page included, and reads the router with `useNavigate()` and `useRouteContext({ from })`. A component no feature owns that needs the router goes in `components/`.
- `features/layout` is the frame of every page and depends on no feature: the route of a layout composes it with the features it needs, as `routes/_authenticated/route.tsx` gives the sidebar the user menu and the side the Preferences keep. Every feature is a module (ADR 0008), an `index.ts`, its interface, and a hidden `lib/`: routes and other features import it through its `index.ts` only (`#/features/layout/index.ts`). `features/users` shows a User wherever one appears (`userLabel`, `UserAvatar`, `teamOptions`) and holds the pages of the Users; it depends on no feature but `layout`. `features/identity` knows who the Current User is (`currentUserQueryOptions`, `useSetCurrentUser`, `isAdmin`), signs in and out, and holds the pages of the visitors; it depends on `users` and `layout`. The other features depend on `identity`, `users`, and `layout` at most, and `profile` on `time-zone`; `preferences` depends on no feature.
- Every route sets its title in `head` with `pageTitle` of `features/layout`: `pageTitle("Todos")`, segments from the most specific, which ends with `brand.pageTitleSuffix`.
- Validate a route's search with an Effect schema: `validateSearch: Schema.toStandardSchemaV1(SignInSearch)`.
- Pages of every Current User go under `routes/_authenticated/app/`, pages of Admins only under `routes/_authenticated/admin/`. Add the page to the `nav` of the sidebar in the route of its root (`app/route.tsx`, `admin/route.tsx`), and a page of `app/` that a phone reaches from anywhere to its `tabBar`, the bar at the bottom of its screen in place of the sidebar.
- A page renders its own top bar, `PageHeader`, with its `title` (the `h1`) after the `trail` of pages that lead to it and `back` for a page reached from another, then what it shows in a `PageContent`, which keeps it in line with the top bar: copy `features/todos/lib/todos-page.tsx`.
- While the Current User is not onboarded (`currentUser.onboardedAt === null`), the `_authenticated` route covers every page under `_authenticated` with `OnboardingDialog`, which cannot be closed (`features/onboarding`).
- The settings of the Current User are one page, `/app/settings`, linked from the user menu and the tab bar: on a phone it lists its sections (`SettingsHome`) and shows one at a time; `SettingsLayout` (`features/settings/lib/settings-layout.tsx`) renders the top bar and the menu of its sections, each a route of `routes/_authenticated/app/settings/` that renders its content only. Add a section to `sections` there, and lay it out with `SettingsCard` (`@quack/ui/components/settings-card`): copy `features/profile/lib/profile-form.tsx`.
- Pages for visitors only go under `routes/_guest/` and redirect a Current User in their `beforeLoad`. Each renders in a `GuestCard` of `features/identity`: copy `features/identity/lib/sign-in-page.tsx`.
- Read a `redirect` search param through `redirectTarget` of `features/identity`: it comes from a link anyone can write.
- A link that looks like a button is a `ButtonLink` (`components/button-link.tsx`).
- A title of a screen outside the top bar is `text-xl font-semibold tracking-tight`, a title of a section `text-sm font-medium`, 8px above its card. A list or a card outside a table is `rounded-xl border`, flat, its rows inset by `px-5`.
- A load that fails is an `Empty` with "Try again" (`DataTableErrorState` in a table), and a refresh that fails is the alert above the list: copy `features/todos/lib/todos-list.tsx`.
- `src/routeTree.gen.ts` is generated: commit it as generated.

## Data

- Call the API with the query options of `api` (`lib/api.ts`): `useQuery(api.todos.list.queryOptions())`, `useMutation(api.todos.create.mutationOptions())`.
- Render a query through `matchQuery(query, { Pending, Error, Success })` (`@quack/ui-state/ui-state`). Anything else that loads answers a `UiState`, matched with `UiState.match`.
- Load data in the browser: in the server render, the API client has no cookie. The one exception is the Current User, which every route gets as `context.currentUser` (`null` for a visitor, never under `_authenticated`).
- A Preference belongs to the device, not to the User: it stays the same when another User signs in on it, and applies to visitors too. It is a ui-sdk preference (`createPreference`, or `createColorScheme` for the theme), declared in `createPreferences` (`features/preferences/lib/preferences.ts`) with a kebab-case cookie name, so the server render reads it. Read it with `usePreference(usePreferences().colorScheme)` (`@ui-sdk/react/preferences`), or a hook of its own when several components read it (`useSidebarSide()`), and change it with `.set(value)`. The root route (`routes/__root.tsx`) passes every Preference to ui-sdk's `Preferences`, which puts its `data-*` attribute on the page: style a Preference from that attribute when CSS can, as the theme does with `data-color-scheme`. A stored value it does not allow is its default, so a Preference changes with no migration.
- A page test sets the Preferences of the device with the `preferences` of `renderApp`, and reads what a page set from the `preferences` it returns: they are kept nowhere.
- After a call that changes who the Current User is, call `useSetCurrentUser()` with the User, or `null` after a sign-out.
- After a call that changes the Current User's own data (their Profile), call `useUpdateCurrentUser()` with the User: it keeps the other queries, since the User is the same.
- A call that fails with `Unauthenticated` needs no handling where it is made: `router.tsx` leads to the sign-in page.
- A web server variable goes in `env/server.ts`, without a `VITE_` prefix. Vite does not load it from `.env`: pass it by name in `vite.config.ts`, as `API_URL` is.

## Tables

A table keeps its whole state in the URL, and the API sorts, filters, and pages it. Copy `features/users/lib/users-list.tsx` and the `validateSearch` of its route.

## Forms

Build a form with `useAppForm` from `@quack/form/use-app-form`: copy `features/todos/lib/todos-form.tsx`.

- Validation does not transform the values, so decode them in `onSubmit` with the schema given to `schemaFormOptions`.
- When the request of `onSubmit` fails, throw `new SubmitFailedError(message)`, or `new FieldRefusedError(name, message)` (`@quack/form/field-refused`) when the API refused the value of one field (a wrong password, an email taken): it shows on that field. Any other error thrown is reported as a bug.
- A control without a `field.Label` takes an `aria-label`.
- Test a form through its page (see Tests), asserting what a user or assistive tech gets: focus, accessible name and description, the live region.

## Tests

- Test a page as a User uses it: `renderApp(url, { api, currentUser, viewport, preferences })` (`testing/render-app.tsx`) renders the whole app at that URL in a real browser, through the router, with the API's `fetch` answered by `api`. Copy `features/todos/todos.test.tsx`, whose in-memory API keeps the Todos and lets a test change how one endpoint answers.
- Components, machines, and helpers are tested through the pages that use them, not alone.
