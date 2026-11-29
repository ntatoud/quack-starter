import { brand } from "@quack/brand/brand";
import { devAccounts, devPassword } from "@quack/contracts/identity/dev-accounts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { createOverrides, failed } from "#/testing/overrides.ts";
import type { Overrides } from "#/testing/overrides.ts";
import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler, RenderAppOptions, RenderedApp } from "#/testing/render-app.tsx";
import { said } from "#/testing/said.ts";

vi.setConfig({ testTimeout: 15_000 });

const password = "correct horse battery";

const ada = testUser({ email: "ada@example.com", id: "user-ada" });

const endpoints = {
  "/api/password-reset": "requestReset",
  "/api/password-reset/confirm": "confirmReset",
  "/api/sign-in": "signIn",
  "/api/sign-out": "signOut",
  "/api/sign-up": "signUp",
  "/api/todos": "todos",
} as const;

type Endpoint = (typeof endpoints)[keyof typeof endpoints];

function endpointOf(request: ReadonlyRequest): Endpoint | undefined {
  return new Map(Object.entries(endpoints)).get(new URL(request.url).pathname);
}

interface IdentityApi extends Overrides<Endpoint> {
  readonly handler: ApiHandler;
  readonly sent: (endpoint: Endpoint) => readonly unknown[];
}

/**
 * The API of the visitors' pages: every sign-in and sign-up gives `user`, and the Current User has no todos. A test
 * replaces how one endpoint answers with `override`, and reads what the pages sent with `sent`.
 */
function identityApi(user = ada): IdentityApi {
  const requests: { readonly endpoint: Endpoint; readonly body: unknown }[] = [];
  const overrides = createOverrides<Endpoint>();

  const answer: Record<Endpoint, ApiHandler> = {
    confirmReset: () => new Response(null, { status: 204 }),
    requestReset: () => new Response(null, { status: 202 }),
    signIn: () => Response.json(user),
    signOut: () => new Response(null, { status: 204 }),
    signUp: () => Response.json(user),
    todos: () => Response.json([]),
  };

  async function handler(request: ReadonlyRequest): Promise<Response> {
    const endpoint = endpointOf(request);

    if (endpoint === undefined) return new Response(null, { status: 404 });

    const body = await request.clone().text();
    requests.push({ body: body === "" ? undefined : JSON.parse(body), endpoint });

    return await (overrides.answerOf(endpoint) ?? answer[endpoint])(request);
  }

  return {
    ...overrides,
    handler,
    sent: (endpoint) => requests.flatMap((sent) => (sent.endpoint === endpoint ? [sent.body] : [])),
  };
}

async function visit(
  url: string,
  api: IdentityApi,
  options: Omit<RenderAppOptions, "api"> = {},
): Promise<RenderedApp> {
  return await renderApp(url, { api: api.handler, currentUser: null, ...options });
}

function email(): Locator {
  return page.getByRole("textbox", { name: "Email" });
}

function alerts(): string[] {
  return page
    .getByRole("alert")
    .elements()
    .map((alert) => alert.textContent)
    .filter((text) => text !== "");
}

function passwordField(): Locator {
  return page.getByLabelText("Password");
}

function heading(): Locator {
  return page.getByRole("heading", { level: 1 });
}

describe("the sign-in page", () => {
  function signIn(): Locator {
    return page.getByRole("button", { name: "Sign in" });
  }

  it("is titled Sign in", async () => {
    expect.hasAssertions();

    await visit("/sign-in", identityApi());

    await expect.element(heading()).toHaveTextContent("Sign in");
    await expect.poll(() => document.title).toBe(`Sign in | ${brand.pageTitleSuffix}`);
  });

  it("signs in with the email as the contract spells it and the password as typed, then leads to the app", async () => {
    expect.hasAssertions();

    const api = identityApi();
    const { router } = await visit("/sign-in", api);

    await email().fill("  Ada@Example.COM ");
    await passwordField().fill(`  ${password} `);
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => router.state.location.pathname).toBe("/app");
    expect(api.sent("signIn")).toStrictEqual([
      { email: "ada@example.com", password: `  ${password} ` },
    ]);
  });

  it("leads back to the page of the app it was given, with its search and hash", async () => {
    expect.hasAssertions();

    const { router } = await visit(
      `/sign-in?${new URLSearchParams({ redirect: "/app/settings/preferences?from=mail#theme" })}`,
      identityApi(),
    );

    await email().fill(ada.email);
    await passwordField().fill(password);
    await signIn().click();

    await expect.poll(() => router.state.location.pathname).toBe("/app/settings/preferences");
    expect(router.state.location.hash).toBe("theme");
    expect(router.state.location.searchStr).toBe("?from=mail");
  });

  // The router of the app then drops the empty segment of `https://` and encodes the search: the page stays in the app.
  it.each([
    {
      pathname: "/https:/evil.example",
      redirect: "/https://evil.example",
      search: {},
      what: "a path that names another site",
    },
    {
      pathname: "/app",
      redirect: "/app?next=https://evil.example",
      search: { next: "https://evil.example" },
      what: "a search that names another site",
    },
    {
      pathname: "/%2F%2Fevil.example",
      redirect: "/%2F%2Fevil.example",
      search: {},
      what: "an encoded protocol-relative path",
    },
  ])("keeps $what, which stays in the app", async ({ pathname, redirect, search }) => {
    expect.hasAssertions();

    const { router } = await visit(`/sign-in?${new URLSearchParams({ redirect })}`, identityApi());

    await email().fill(ada.email);
    await passwordField().fill(password);
    await signIn().click();

    await expect.poll(() => router.state.location.pathname).toBe(pathname);
    expect({ ...router.state.location.search }).toStrictEqual(search);
  });

  it.each([
    ["an absolute URL", "https://evil.example/todos"],
    ["an absolute URL in another case", "HTTPS://evil.example"],
    ["a URL with no slashes", "https:evil.example"],
    ["a protocol-relative URL", "//evil.example/todos"],
    ["a backslash the browser reads as a slash", String.raw`/\evil.example`],
    ["two backslashes", String.raw`\\evil.example`],
    ["a tab the browser drops", "/\t/evil.example"],
    ["a line break the browser drops", "/\n/evil.example"],
    ["a leading space", " //evil.example"],
    ["a dot segment that resolves to a protocol-relative URL", "/.//evil.example"],
    ["a parent segment that resolves to one", "/todos/..//evil.example"],
    ["an encoded dot segment that resolves to one", "/%2e//evil.example"],
    ["a dot segment before a backslash", String.raw`/./\evil.example`],
    ["a dot segment before a tab the browser drops", "/.\t//evil.example"],
    ["a script, its scheme split by a tab the browser drops", "java\tscript:alert(1)"],
    ["a data URL", "data:text/html,<script>alert(1)</script>"],
    ["a relative path", "todos"],
    ["a path relative to the current one", "../todos"],
    ["a search alone", "?redirect=/todos"],
  ])("leads to the app, not to %s it was given", async (_what, redirect) => {
    expect.hasAssertions();

    const { router } = await visit(`/sign-in?${new URLSearchParams({ redirect })}`, identityApi());

    await email().fill(ada.email);
    await passwordField().fill(password);
    await signIn().click();

    await expect.poll(() => router.state.location.href).toBe("/app");
  });

  it("leads a Current User away, to the page it was given", async () => {
    expect.hasAssertions();

    const { router } = await visit(
      `/sign-in?${new URLSearchParams({ redirect: "/app/settings/preferences" })}`,
      identityApi(),
      { currentUser: ada },
    );

    await expect.poll(() => router.state.location.pathname).toBe("/app/settings/preferences");
  });

  it("says that the email or the password is wrong, and signs no one in", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("signIn", () => Response.json({ _tag: "InvalidCredentials" }, { status: 401 }));
    const { router } = await visit("/sign-in", api);

    await email().fill(ada.email);
    await passwordField().fill(password);
    await signIn().click();

    await expect.poll(said).toContain("Wrong email or password.");
    expect(router.state.location.pathname).toBe("/sign-in");
  });

  it.each([
    [30, "30 seconds"],
    [1, "1 second"],
    [60, "1 minute"],
    [61, "2 minutes"],
  ])("says to wait %i s as %s after too many attempts", async (retryAfter, wait) => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("signIn", () =>
      Response.json({ _tag: "TooManyAttempts", retryAfter }, { status: 429 }),
    );
    await visit("/sign-in", api);

    await email().fill(ada.email);
    await passwordField().fill(password);
    await signIn().click();

    await expect.poll(said).toContain(`Too many attempts. Try again in ${wait}.`);
  });

  it("says that the sign-in failed when the API does not answer as the contract says", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("signIn", failed);
    await visit("/sign-in", api);

    await email().fill(ada.email);
    await passwordField().fill(password);
    await signIn().click();

    await expect.poll(said).toContain("Could not sign in. Try again.");
  });

  it("links to sign up and to reset a forgotten password", async () => {
    expect.hasAssertions();

    await visit("/sign-in", identityApi());

    await expect
      .element(page.getByRole("link", { name: "Sign up" }))
      .toHaveAttribute("href", "/sign-up");
    await expect
      .element(page.getByRole("link", { name: "Forgot password?" }))
      .toHaveAttribute("href", "/forgot-password");
  });

  it("signs in, in development, as the seeded account of a Role", async () => {
    expect.hasAssertions();

    const api = identityApi(testUser({ email: devAccounts.admin, role: "admin" }));
    const { router } = await visit("/sign-in", api);

    await page.getByRole("button", { name: "As admin" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/app");
    expect(api.sent("signIn")).toStrictEqual([{ email: devAccounts.admin, password: devPassword }]);
  });

  it("says, in development, when the seeded account is not in the database", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("signIn", () => Response.json({ _tag: "InvalidCredentials" }, { status: 401 }));
    const { router } = await visit("/sign-in", api);

    await page.getByRole("button", { name: "As user" }).click();

    await expect.poll(alerts).toEqual(["Could not sign in. Are the dev accounts in the database?"]);
    expect(router.state.location.pathname).toBe("/sign-in");
  });
});

describe("the sign-up page", () => {
  function signUp(): Locator {
    return page.getByRole("button", { name: "Sign up" });
  }

  it("reports an email and a password the contract refuses, and sends nothing", async () => {
    expect.hasAssertions();

    const api = identityApi();
    await visit("/sign-up", api);

    await email().fill("ada");
    await passwordField().fill("too short");
    await signUp().click();

    await expect.element(email()).toHaveFocus();
    await expect
      .element(email())
      .toHaveAccessibleDescription("Enter an email address, like name@example.com");
    await expect
      .element(passwordField())
      .toHaveAccessibleDescription("Password must be at least 12 characters");
    expect(api.sent("signUp")).toStrictEqual([]);
  });

  it("sends the email as the contract spells it, the password as typed, and the browser's time zone, then leads to the app", async () => {
    expect.hasAssertions();

    const api = identityApi();
    const { router } = await visit("/sign-up", api);

    await email().fill("  Ada@Example.COM ");
    await passwordField().fill(`  ${password} `);
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => router.state.location.pathname).toBe("/app");
    expect(api.sent("signUp")).toStrictEqual([
      {
        email: "ada@example.com",
        password: `  ${password} `,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    ]);
  });

  it("says that the email is already taken, and signs no one up", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("signUp", () => Response.json({ _tag: "EmailAlreadyTaken" }, { status: 409 }));
    const { router } = await visit("/sign-up", api);

    await email().fill(ada.email);
    await passwordField().fill(password);
    await userEvent.keyboard("{Enter}");

    await expect.poll(said).toContain("A user already signed up with this email.");
    await expect.element(email()).toHaveValue(ada.email);
    expect(router.state.location.pathname).toBe("/sign-up");
  });

  it("says that the sign-up failed when the API does not answer as the contract says", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("signUp", failed);
    await visit("/sign-up", api);

    await email().fill(ada.email);
    await passwordField().fill(password);
    await userEvent.keyboard("{Enter}");

    await expect.poll(said).toContain("Could not sign up. Try again.");
  });
});

describe("the page to reset a forgotten password", () => {
  function send(): Locator {
    return page.getByRole("button", { name: "Send the link" });
  }

  it("sends the email as the contract spells it, then says a link was sent if an account exists", async () => {
    expect.hasAssertions();

    const api = identityApi();
    await visit("/forgot-password", api);

    await email().fill("  Ada@Example.COM ");
    await userEvent.keyboard("{Enter}");

    await expect
      .poll(() => said().join(" "))
      .toContain("If an account exists for ada@example.com, we sent it a link");
    await expect.element(email()).not.toBeInTheDocument();
    expect(api.sent("requestReset")).toStrictEqual([{ email: "ada@example.com" }]);
  });

  it("reports an email the contract refuses, and sends nothing", async () => {
    expect.hasAssertions();

    const api = identityApi();
    await visit("/forgot-password", api);

    await email().fill("ada");
    await send().click();

    await expect
      .element(email())
      .toHaveAccessibleDescription(
        "The one you sign in with. Enter an email address, like name@example.com",
      );
    expect(api.sent("requestReset")).toStrictEqual([]);
  });

  it("says how long to wait when too many links were asked for", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("requestReset", () =>
      Response.json({ _tag: "TooManyAttempts", retryAfter: 120 }, { status: 429 }),
    );
    await visit("/forgot-password", api);

    await email().fill(ada.email);
    await send().click();

    await expect.poll(said).toContain("Too many attempts. Try again in 2 minutes.");
    await expect.element(email()).toHaveValue(ada.email);
  });

  it("says that the link could not be sent when the API does not answer as the contract says", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("requestReset", failed);
    await visit("/forgot-password", api);

    await email().fill(ada.email);
    await send().click();

    await expect.poll(said).toContain("Could not send the link. Try again.");
  });
});

describe("the page to choose a new password", () => {
  function newPassword(): Locator {
    return page.getByLabelText("New password");
  }

  function submit(): Locator {
    return page.getByRole("button", { name: "Set the new password" });
  }

  function askAgain(): Locator {
    return page.getByRole("link", { name: "Ask for a new link" });
  }

  it("sends the token of the link and the password as typed, then leads to sign in", async () => {
    expect.hasAssertions();

    const api = identityApi();
    const { router } = await visit("/reset-password?token=token-from-the-mail", api);

    await newPassword().fill(` ${password} `);
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => router.state.location.pathname).toBe("/sign-in");
    await expect.element(page.getByText("Password changed")).toBeVisible();
    expect(api.sent("confirmReset")).toStrictEqual([
      { password: ` ${password} `, token: "token-from-the-mail" },
    ]);
  });

  it("reports a password the contract refuses, and sends nothing", async () => {
    expect.hasAssertions();

    const api = identityApi();
    await visit("/reset-password?token=token-from-the-mail", api);

    await newPassword().fill("too short");
    await submit().click();

    await expect
      .element(newPassword())
      .toHaveAccessibleDescription("Password must be at least 12 characters");
    expect(api.sent("confirmReset")).toStrictEqual([]);
  });

  it("says that a used or expired link is no longer valid, and links to ask for a new one", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("confirmReset", () => Response.json({ _tag: "ExpiredLink" }, { status: 410 }));
    await visit("/reset-password?token=token-from-the-mail", api);

    await newPassword().fill(password);
    await submit().click();

    await expect
      .element(page.getByText("This link has expired or was already used."))
      .toBeVisible();
    await expect.element(askAgain()).toHaveAttribute("href", "/forgot-password");
    await expect.element(newPassword()).not.toBeInTheDocument();
  });

  it("says that a link with no token is no longer valid", async () => {
    expect.hasAssertions();

    await visit("/reset-password", identityApi());

    await expect.element(askAgain()).toHaveAttribute("href", "/forgot-password");
    expect(newPassword().elements()).toStrictEqual([]);
  });

  it("says that the password could not be set when the API does not answer as the contract says", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("confirmReset", failed);
    const { router } = await visit("/reset-password?token=token-from-the-mail", api);

    await newPassword().fill(password);
    await submit().click();

    await expect.poll(said).toContain("Could not set the password. Try again.");
    expect(router.state.location.pathname).toBe("/reset-password");
  });
});

describe("signing out", () => {
  async function signOutFromMenu(): Promise<void> {
    await page.getByRole("button", { name: ada.email }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
  }

  it("leads to the sign-in page, and drops what the app kept of the User", async () => {
    expect.hasAssertions();

    const api = identityApi();
    const { router, queryClient } = await visit("/app", api, { currentUser: ada });
    await expect.element(page.getByRole("textbox", { name: "New todo" })).toBeVisible();

    await signOutFromMenu();

    await expect.poll(() => router.state.location.pathname).toBe("/sign-in");
    expect(api.sent("signOut")).toHaveLength(1);
    expect(queryClient.getQueryCache().findAll({ queryKey: ["todos"] })).toStrictEqual([]);
  });

  it("says that the sign-out failed, in the menu, and stays", async () => {
    expect.hasAssertions();

    const api = identityApi();
    api.override("signOut", failed);
    const { router } = await visit("/app", api, { currentUser: ada });

    await signOutFromMenu();

    await expect.poll(alerts).toContain("Could not sign out. Try again.");
    expect(router.state.location.pathname).toBe("/app");
  });
});
