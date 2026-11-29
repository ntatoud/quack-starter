import type { Role, User } from "@quack/contracts/identity/user";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import type { ParsedLocation } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";

import { currentUserQueryOptions } from "#/features/identity/index.ts";
import { routeTree } from "#/routeTree.gen.ts";
import { testProviders } from "#/testing/test-providers.tsx";

vi.setConfig({ testTimeout: 15_000 });

function currentUserOf(who: Role | "visitor"): typeof User.Encoded | null {
  if (who === "visitor") return null;

  return {
    createdAt: "2026-01-01T00:00:00.000Z",
    email: "someone@quack.dev",
    id: "user-1",
    lastSignInAt: null,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    profile: null,
    role: who,
    status: "active",
    timeZone: "Europe/Paris",
  };
}

async function routerAt(path: string, who: Role | "visitor"): Promise<ParsedLocation> {
  const { queryClient } = testProviders();
  queryClient.setQueryData(currentUserQueryOptions.queryKey, currentUserOf(who));

  const router = createRouter({
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree,
  });

  await router.load();

  return router.state.location;
}

async function landingOf(path: string, who: Role | "visitor"): Promise<string> {
  const { pathname } = await routerAt(path, who);

  return pathname;
}

describe("the roots of the app", () => {
  it.each([
    ["/", "user", "/app"],
    ["/", "admin", "/app"],
    ["/app", "admin", "/app"],
    ["/app/settings", "user", "/app/settings"],
    ["/admin", "admin", "/admin/users"],
    ["/admin", "user", "/app"],
    ["/admin/users", "user", "/app"],
    ["/app", "visitor", "/sign-in"],
    ["/admin/users", "visitor", "/sign-in"],
  ] as const)("lead %s, for a %s, to %s", async (path, who, landing) => {
    expect.hasAssertions();

    await expect(landingOf(path, who)).resolves.toBe(landing);
  });
});

function paramsOf(search: string): [string, string][] {
  return [...new URLSearchParams(search)];
}

describe("the authorization page of an AI Client", () => {
  // As AI Clients write it: a state that reads as a number, a scope with a space, URLs as values.
  const authorize =
    "/oauth/authorize?response_type=code&client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fclient.json" +
    "&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&state=00123" +
    "&scope=todos%3Alist%20todos%3Awrite&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  const authorizeSearch = authorize.slice(authorize.indexOf("?"));

  it("sends a visitor to sign in, and back to the whole authorization URL", async () => {
    expect.hasAssertions();

    const signIn = await routerAt(authorize, "visitor");

    expect(signIn.pathname).toBe("/sign-in");
    const back = await routerAt(`/sign-in${signIn.searchStr}`, "user");

    expect(back.pathname).toBe("/oauth/authorize");
    expect(paramsOf(back.searchStr)).toStrictEqual(paramsOf(authorizeSearch));
  });

  it("stays for a signed-in User", async () => {
    expect.hasAssertions();

    const location = await routerAt(authorize, "user");

    expect(location.pathname).toBe("/oauth/authorize");
    expect(paramsOf(location.searchStr)).toStrictEqual(paramsOf(authorizeSearch));
  });
});
