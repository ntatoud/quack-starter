import { Unauthenticated } from "@quack/contracts/identity/identity-errors";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, stringifySearchWith } from "@tanstack/react-router";
import type { RouterHistory } from "@tanstack/react-router";
import { Schema } from "effect";

import { setCurrentUserData, signInLocation } from "#/features/identity/index.ts";
import { cookiePreferences, PreferencesContext } from "#/features/preferences/index.ts";
import type { Preferences } from "#/features/preferences/index.ts";
import { routeTree } from "#/routeTree.gen.ts";
import { inBackground } from "#/lib/in-background.ts";

type AppRouter = ReturnType<typeof createRouter<typeof routeTree>>;

interface RouterContext {
  readonly queryClient: QueryClient;
}

// A call without a Session would fail again: retrying only delays the sign-in page.
function retry(failureCount: number, error: Readonly<Error>): boolean {
  return !Schema.is(Unauthenticated)(error) && failureCount < 3;
}

// A name has no comma: a comma parts the names of a list.
const Name = Schema.NonEmptyString.check(Schema.isPattern(/^[^,]+$/u));
const isNameList = Schema.is(Schema.NonEmptyArray(Name));

function stringifyValue(value: Readonly<object> | string): string {
  if (isNameList(value)) return value.join(",");

  return JSON.stringify(value);
}

const stringifyValues = stringifySearchWith(stringifyValue, JSON.parse);

// A list of names, as the columns of a table hidden or pinned, reads in the URL as `?pinned=role,email`, not as its
// JSON (`?pinned=%5B%22role%22%5D`); the schema of the route splits it back. Any other value keeps the router's JSON.
// A comma needs no escape in a query, and reads the same either way.
function stringifySearch(search: Readonly<object>): string {
  return stringifyValues(search).replaceAll("%2C", ",");
}

/** A test passes its own history and Preferences, which then live in memory, not in the URL bar and the cookies. */
interface RouterOptions {
  readonly history?: RouterHistory;
  readonly preferences?: Preferences;
}

function getRouter({ history, preferences = cookiePreferences() }: RouterOptions = {}): AppRouter {
  function onError(error: Readonly<Error>): void {
    if (!Schema.is(Unauthenticated)(error)) return;
    setCurrentUserData(queryClient, null);
    const { pathname, href } = router.state.location;
    const signIn = signInLocation(href);

    // Several calls can fail at once: the first one already led to the sign-in page.
    if (pathname === signIn.to) return;
    inBackground(router.navigate(signIn));
  }

  // One client per router: on the server that is one per request, so no cache is shared between users.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry } },
    mutationCache: new MutationCache({ onError }),
    queryCache: new QueryCache({ onError }),
  });

  const router = createRouter({
    Wrap: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <PreferencesContext value={preferences}>{children}</PreferencesContext>
      </QueryClientProvider>
    ),
    context: { queryClient },
    defaultPreload: "intent",
    routeTree,
    scrollRestoration: true,
    stringifySearch,
  });

  if (history !== undefined) router.update({ ...router.options, history });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

export { getRouter };

export type { AppRouter, RouterContext, RouterOptions };
