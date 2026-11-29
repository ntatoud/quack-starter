import type { User } from "@quack/contracts/identity/user";
import type { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, HeadContent, RouterProvider } from "@tanstack/react-router";
import { vi } from "vite-plus/test";
import type { Mock } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import type { ReactNode, ReactElement } from "react";
import { render } from "vitest-browser-react";

import { currentUserQueryOptions } from "#/features/identity/index.ts";
import { RootBody } from "#/features/layout/index.ts";
import { createPreferences, usePreferences } from "#/features/preferences/index.ts";
import type { PreferenceValues, Preferences } from "#/features/preferences/index.ts";
import { getRouter } from "#/router.tsx";
import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import type { AppRouter } from "#/router.tsx";
import { routeTree } from "#/routeTree.gen.ts";

type ApiHandler = (request: ReadonlyRequest) => Response | Promise<Response>;

function unset(): never {
  throw new Error("renderApp sets how the API answers.");
}

let handle: ApiHandler = unset;

// The API client keeps the `fetch` it first saw, so one stub serves every test and each render sets its handler.
const fetch = vi.fn<typeof globalThis.fetch>(
  async (input: RequestInfo | URL, init?: RequestInit) => await handle(new Request(input, init)),
);

vi.stubGlobal("fetch", fetch);

function Body({ children }: Readonly<{ children: ReactNode }>): ReactElement {
  return (
    <RootBody preferences={Object.values(usePreferences())}>
      {/* React puts the title of the page, which the routes' `head` names, in the `<head>` of the test's page. */}
      <HeadContent />
      {children}
    </RootBody>
  );
}

// The test runs in a page of its own, where the app's `<html>` would render inside a `<div>`: the app renders its body.
Object.assign(routeTree.options, { shellComponent: Body });

function testUser(overrides: Partial<typeof User.Encoded> = {}): typeof User.Encoded {
  return {
    createdAt: "2026-01-01T00:00:00.000Z",
    email: "someone@quack.dev",
    id: "user-1",
    lastSignInAt: null,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    profile: null,
    role: "user",
    status: "active",
    timeZone: "Europe/Paris",
    ...overrides,
  };
}

const viewports = { desktop: [1280, 800], phone: [375, 800] } as const;

interface RenderAppOptions {
  readonly api: ApiHandler;
  /** The Current User, `null` for a visitor: a signed-in User by default. */
  readonly currentUser?: typeof User.Encoded | null;
  readonly viewport?: keyof typeof viewports;
  /** The Preferences of the device, their defaults otherwise. */
  readonly preferences?: Partial<PreferenceValues>;
}

interface RenderedApp {
  readonly fetch: Mock<typeof globalThis.fetch>;
  readonly preferences: Preferences;
  readonly queryClient: QueryClient;
  readonly router: AppRouter;
}

/**
 * Renders the whole app at `url`, as a User would open it, with the API answered by `api`. The Current User comes in
 * with the page, from the web server, which a test has not: it is given.
 */
async function renderApp(
  url: string,
  {
    api,
    currentUser = testUser(),
    viewport = "desktop",
    preferences: values = {},
  }: RenderAppOptions,
): Promise<RenderedApp> {
  handle = api;
  fetch.mockClear();
  const [width, height] = viewports[viewport];
  await page.viewport(width, height);

  const preferences = createPreferences();

  if (values.colorScheme !== undefined) preferences.colorScheme.set(values.colorScheme);

  if (values.sidebarSide !== undefined) preferences.sidebarSide.set(values.sidebarSide);

  const router = getRouter({
    history: createMemoryHistory({ initialEntries: [url] }),
    preferences,
  });

  const { queryClient } = router.options.context;
  // A request that fails fails at once: the retries of the app would only slow the test down.
  queryClient.setDefaultOptions({ queries: { retry: false } });
  queryClient.setQueryData(currentUserQueryOptions.queryKey, currentUser);

  await router.load();
  await render(<RouterProvider router={router} />);

  return { fetch, preferences, queryClient, router };
}

export { renderApp, testUser };

export type { ApiHandler, RenderAppOptions, RenderedApp };
