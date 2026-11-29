import type { AuthorizationRequest } from "@quack/contracts/oauth/authorization-request";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { createOverrides, failed } from "#/testing/overrides.ts";
import type { Overrides } from "#/testing/overrides.ts";
import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler, RenderedApp } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

const ada = testUser({ email: "ada@quack.dev", id: "user-ada" });

const clientId = "https://claude.ai/oauth/client.json";

const params = {
  client_id: clientId,
  scope: "todos:list todos:write todos:delete",
  state: "00123",
};

const url = `/oauth/authorize?${new URLSearchParams(params)}`;

function checked(
  fields: Partial<typeof AuthorizationRequest.Encoded> = {},
): typeof AuthorizationRequest.Encoded {
  return {
    aiClient: { host: "claude.ai", id: clientId, name: "Claude" },
    consentRemembered: false,
    csrfToken: "the-csrf-token",
    grantablePermissions: ["todos:list", "todos:write", "todos:delete"],
    grantedPermissions: null,
    loopbackOnly: false,
    permissions: ["todos:list", "todos:write", "todos:delete"],
    redirectHost: "claude.ai",
    ...fields,
  };
}

const endpoints = {
  "/api/oauth/authorize/approve": "approve",
  "/api/oauth/authorize/check": "check",
  "/api/oauth/authorize/deny": "deny",
  "/api/sign-out": "signOut",
} as const;

type Endpoint = (typeof endpoints)[keyof typeof endpoints];

function endpointOf(request: ReadonlyRequest): Endpoint | undefined {
  return new Map(Object.entries(endpoints)).get(new URL(request.url).pathname);
}

interface OauthApi extends Overrides<Endpoint> {
  readonly handler: ApiHandler;
  readonly sent: (endpoint: Endpoint) => readonly unknown[];
}

/**
 * The API of the consent page: the check answers `request`, and a decision goes back to `returnUrl` (a hash on the
 * test's own page, since the browser cannot be sent to the AI Client's site). A test replaces how one endpoint
 * answers with `override`, and reads what the page sent with `sent`.
 */
function oauthApi(request: typeof AuthorizationRequest.Encoded = checked()): OauthApi {
  const requests: { readonly endpoint: Endpoint; readonly body: unknown }[] = [];
  const overrides = createOverrides<Endpoint>();

  function returnUrl(outcome: string): string {
    return `${location.origin}${location.pathname}${location.search}#${outcome}`;
  }

  const answer: Record<Endpoint, ApiHandler> = {
    approve: () => Response.json({ redirectTo: returnUrl("approved") }),
    check: () => Response.json(request),
    deny: () => Response.json({ redirectTo: returnUrl("denied") }),
    signOut: () => new Response(null, { status: 204 }),
  };

  async function handler(incoming: ReadonlyRequest): Promise<Response> {
    const endpoint = endpointOf(incoming);

    if (endpoint === undefined) return new Response(null, { status: 404 });

    const body = await incoming.clone().text();
    requests.push({ body: body === "" ? undefined : JSON.parse(body), endpoint });

    return await (overrides.answerOf(endpoint) ?? answer[endpoint])(incoming);
  }

  function sent(endpoint: Endpoint): readonly unknown[] {
    return requests.flatMap((entry) => (entry.endpoint === endpoint ? [entry.body] : []));
  }

  return { ...overrides, handler, sent };
}

async function visit(api: OauthApi, at = url): Promise<RenderedApp> {
  // The decisions of an earlier test left their hash on the page of the browser.
  history.replaceState(null, "", `${location.pathname}${location.search}`);

  return await renderApp(at, { api: api.handler, currentUser: ada });
}

function permission(name: string): Locator {
  return page.getByRole("checkbox", { exact: true, name });
}

function approve(): Locator {
  return page.getByRole("button", { name: "Approve" });
}

function deny(): Locator {
  return page.getByRole("button", { name: "Deny" });
}

function sentence(): Locator {
  return page.getByRole("heading", { level: 1 });
}

function alert(): Locator {
  return page.getByRole("alert").filter({ hasText: /\S/u });
}

describe("the authorization page", () => {
  it("says in one sentence who asks for what, and focuses it", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    await visit(api);

    await expect
      .element(sentence())
      .toHaveTextContent("Claude, from claude.ai, wants todos:list, todos:write, and todos:delete");
    await expect.element(sentence()).toHaveFocus();
    expect(api.sent("check")).toStrictEqual([params]);
  });

  it("keeps only the parameters of an authorization request, as written", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    await visit(api, `${url}&other=x`);

    await expect.element(sentence()).toBeVisible();
    expect(api.sent("check")).toStrictEqual([params]);
  });

  it("names a single Permission with no list", async () => {
    expect.hasAssertions();

    await visit(oauthApi(checked({ permissions: ["todos:write"] })));

    await expect.element(sentence()).toHaveTextContent("Claude, from claude.ai, wants todos:write");
  });

  it("names only what is new to an AI Client the User already gave a Grant", async () => {
    expect.hasAssertions();

    await visit(oauthApi(checked({ grantedPermissions: ["todos:list"] })));

    await expect
      .element(sentence())
      .toHaveTextContent("Claude, from claude.ai, now also wants todos:write and todos:delete");
  });

  it("names everything again when the request asks for nothing the Grant lacks", async () => {
    expect.hasAssertions();

    await visit(
      oauthApi(
        checked({ grantedPermissions: ["todos:list", "todos:write"], permissions: ["todos:list"] }),
      ),
    );

    await expect.element(sentence()).toHaveTextContent("Claude, from claude.ai, wants todos:list");
  });

  it("offers each Permission a Grant may hold by name, those asked for ticked", async () => {
    expect.hasAssertions();

    await visit(oauthApi(checked({ permissions: ["todos:list", "todos:write"] })));

    await expect.element(page.getByRole("group", { name: "Permissions" })).toBeVisible();
    await expect.element(permission("todos:list")).toBeChecked();
    await expect.element(permission("todos:write")).toBeChecked();
    await expect.element(permission("todos:delete")).not.toBeChecked();
    await expect.element(permission("todos:list")).not.toHaveAccessibleDescription();
  });

  it("ticks what the Grant already holds too, and says which ones it holds", async () => {
    expect.hasAssertions();

    await visit(
      oauthApi(checked({ grantedPermissions: ["todos:delete"], permissions: ["todos:list"] })),
    );

    await expect.element(permission("todos:list")).toBeChecked();
    await expect.element(permission("todos:list")).toHaveAccessibleDescription("New");
    await expect.element(permission("todos:write")).not.toBeChecked();
    await expect.element(permission("todos:write")).toHaveAccessibleDescription("New");
    await expect.element(permission("todos:delete")).toBeChecked();
    await expect.element(permission("todos:delete")).toHaveAccessibleDescription("Already given");
  });

  it("approves the Permissions the User ticked, fewer or more than asked", async () => {
    expect.hasAssertions();

    const api = oauthApi(checked({ permissions: ["todos:list", "todos:write"] }));
    await visit(api);

    await permission("todos:write").click();
    await permission("todos:delete").click();
    await approve().click();

    await expect.poll(() => api.sent("approve")).toHaveLength(1);
    expect(api.sent("approve")).toStrictEqual([
      { ...params, csrfToken: "the-csrf-token", permissions: ["todos:list", "todos:delete"] },
    ]);
  });

  it("cannot approve nothing, but can still deny", async () => {
    expect.hasAssertions();

    await visit(oauthApi(checked({ permissions: ["todos:list"] })));

    await permission("todos:list").click();

    await expect.element(approve()).toBeDisabled();
    await expect.element(deny()).toBeEnabled();
    await permission("todos:write").click();
    await expect.element(approve()).toBeEnabled();
  });

  it("leads from the sentence to the Permissions, Approve, then Deny, by keyboard", async () => {
    expect.hasAssertions();

    await visit(oauthApi());
    await expect.element(sentence()).toHaveFocus();

    for (const name of ["todos:list", "todos:write", "todos:delete"]) {
      await userEvent.tab();
      await expect.element(permission(name)).toHaveFocus();
    }

    await userEvent.tab();
    await expect.element(approve()).toHaveFocus();
    await userEvent.tab();
    await expect.element(deny()).toHaveFocus();
  });

  it("folds the details: the redirect host and the unverified name", async () => {
    expect.hasAssertions();

    await visit(oauthApi());
    const details = page.getByRole("group").filter({ hasText: /^Details/u });

    await expect.element(details.getByText(/afterwards/u)).not.toBeVisible();
    await page.getByText("Details").click();

    await expect.element(details).toMatchTextContent(/You go back to claude\.ai afterwards\./u);
    await expect
      .element(details)
      .toMatchTextContent(
        /The name “Claude” is what the AI Client says it is\. Only claude\.ai is verified\./u,
      );
  });

  it("warns inline when the AI Client runs on this machine", async () => {
    expect.hasAssertions();

    await visit(oauthApi(checked({ loopbackOnly: true, redirectHost: "localhost" })));

    await expect
      .element(page.getByRole("note"))
      .toHaveTextContent(
        "Runs on this machine. Any program on it could claim to be Claude. Approve only if you started it yourself.",
      );
  });

  it("gives no warning for an AI Client on the web", async () => {
    expect.hasAssertions();

    await visit(oauthApi());

    await expect.element(sentence()).toBeVisible();
    expect(page.getByRole("note").elements()).toHaveLength(0);
  });

  it("approving sends the decision with the CSRF token and goes back to the AI Client", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    await visit(api);

    await approve().click();

    await expect.poll(() => location.hash).toBe("#approved");
    expect(api.sent("approve")).toStrictEqual([
      {
        ...params,
        csrfToken: "the-csrf-token",
        permissions: ["todos:list", "todos:write", "todos:delete"],
      },
    ]);
    await expect
      .element(page.getByRole("status").filter({ hasText: /\S/u }))
      .toHaveTextContent("Going back to Claude…");
  });

  it("denying goes back to the AI Client with the refusal", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    await visit(api);

    await deny().click();

    await expect.poll(() => location.hash).toBe("#denied");
    expect(api.sent("deny")).toStrictEqual([{ ...params, csrfToken: "the-csrf-token" }]);
  });

  it("answers once: nothing can be changed or sent again while the answer is on its way", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    api.override("approve", async () => await Promise.withResolvers<Response>().promise);

    await visit(api);

    await approve().click();

    await expect.element(approve()).toBeDisabled();
    await expect.element(deny()).toBeDisabled();
    await expect.element(permission("todos:list")).toBeDisabled();
    expect(api.sent("deny")).toStrictEqual([]);
  });

  it("leaves for good once the answer went through: nothing is left to approve or deny", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    await visit(api);

    await approve().click();

    await expect.poll(() => location.hash).toBe("#approved");
    await expect
      .element(page.getByRole("status").filter({ hasText: /\S/u }))
      .toHaveTextContent("Going back to Claude…");
    await expect
      .element(page.getByRole("button", { name: /^(?:Approve|Deny)$/u }))
      .not.toBeInTheDocument();
    await expect.element(permission("todos:list")).not.toBeInTheDocument();
    expect(api.sent("deny")).toStrictEqual([]);
    expect(api.sent("approve")).toHaveLength(1);
  });

  it("says when a decision could not be sent, and leaves it to send again", async () => {
    expect.hasAssertions();

    const api = oauthApi(checked({ permissions: ["todos:list"] }));
    api.override("approve", failed);
    await visit(api);

    await approve().click();

    await expect.element(alert()).toHaveTextContent("Could not send your answer. Try again.");
    await expect.element(approve()).toBeEnabled();
    expect(location.hash).toBe("");
  });

  it("lets the User change their answer after a decision could not be sent, ticks included", async () => {
    expect.hasAssertions();

    const api = oauthApi(checked({ permissions: ["todos:list"] }));
    api.override("approve", failed);
    await visit(api);

    await approve().click();
    await expect.element(alert()).toBeVisible();

    await permission("todos:list").click();
    await deny().click();

    await expect.poll(() => location.hash).toBe("#denied");
  });

  it("shows who is signed in, with a way to switch account", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    const { router } = await visit(api);

    await expect
      .element(page.getByText(/^Signed in as/u))
      .toHaveTextContent("Signed in as ada@quack.dev. Not you? Switch account");
    await page.getByRole("button", { name: "Not you? Switch account" }).click();

    await expect.poll(() => api.sent("signOut")).toHaveLength(1);
    await expect.poll(() => router.state.location.pathname).toBe("/sign-in");
  });

  it("shows why Quack refuses the request, with nothing to approve", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    api.override("check", () =>
      Response.json(
        {
          _tag: "AuthorizationRequestRefused",
          error: "invalid_request",
          error_description: "redirect_uri is not one of the AI Client's",
        },
        { status: 400 },
      ),
    );
    await visit(api);

    await expect
      .element(alert())
      .toHaveTextContent(
        "This request cannot be approvedredirect_uri is not one of the AI Client's",
      );
    expect(approve().elements()).toHaveLength(0);
  });

  it("says how long to wait when the User made Quack fetch too many documents", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    api.override("check", () =>
      Response.json({ _tag: "TooManyAttempts", retryAfter: 600 }, { status: 429 }),
    );
    await visit(api);

    await expect
      .element(alert())
      .toHaveTextContent("Could not load the requestToo many attempts. Try again in 10 minutes.");
    expect(approve().elements()).toHaveLength(0);
  });

  it("says when the request could not be checked, and checks it again", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    api.override("check", failed);
    await visit(api);

    await expect.element(alert()).toMatchTextContent(/^Could not load the request/u);
    api.restore("check");
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.element(approve()).toBeVisible();
  });
});

describe("the authorization page, when Quack remembers the consent", () => {
  it("approves at once, with what the Grant holds, without asking", async () => {
    expect.hasAssertions();

    const api = oauthApi(
      checked({
        consentRemembered: true,
        grantedPermissions: ["todos:list", "todos:write"],
        permissions: ["todos:list"],
      }),
    );

    // The router follows a redirect to its own origin inside the app, where it is a page of its own.
    api.override("approve", () =>
      Response.json({ redirectTo: `${location.origin}/auth_callback?code=abc` }),
    );
    const { router } = await visit(api);

    await expect.poll(() => router.state.location.pathname).toBe("/auth_callback");
    expect({ ...router.state.location.search }).toStrictEqual({ code: "abc" });
    expect(api.sent("approve")).toStrictEqual([
      { ...params, csrfToken: "the-csrf-token", permissions: ["todos:list", "todos:write"] },
    ]);
    expect(approve().elements()).toHaveLength(0);
  });

  it("asks when Quack does not remember the consent", async () => {
    expect.hasAssertions();

    const api = oauthApi();
    await visit(api);

    await expect.element(approve()).toBeVisible();
    expect(api.sent("approve")).toStrictEqual([]);
  });

  it("asks when the approval fails", async () => {
    expect.hasAssertions();

    const api = oauthApi(checked({ consentRemembered: true }));
    api.override("approve", failed);
    await visit(api);

    await expect.element(approve()).toBeVisible();
    expect(api.sent("approve")).toHaveLength(1);
  });
});
