import { Effect, Schema } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

const password = "correct horse battery staple";

const ada = testUser({ email: "ada@example.com", id: "user-ada" });

const NewEmailRequest = Schema.Struct({ newEmail: Schema.String });

const decodeRequest = Schema.decodeEffect(Schema.fromJsonString(NewEmailRequest));

type Endpoint = "me" | "request" | "cancel" | "confirm";

function endpointOf(request: Request): Endpoint | undefined {
  const { pathname } = new URL(request.url);

  if (pathname === "/api/me") return "me";

  if (pathname === "/api/me/email-change")
    return request.method === "DELETE" ? "cancel" : "request";

  if (pathname === "/api/email-change/confirm") return "confirm";

  return undefined;
}

/**
 * The API of the Email Change, which keeps the pending email as the server does. A test replaces how one endpoint
 * answers in `overrides`, and reads what the pages sent with `sent`.
 */
function emailChangeApi() {
  let pendingEmail: string | null = null;
  const requests: { readonly endpoint: Endpoint; readonly body: unknown }[] = [];
  const overrides: Partial<Record<Endpoint, ApiHandler>> = {};

  const answer: Record<Endpoint, ApiHandler> = {
    cancel: () => {
      pendingEmail = null;

      return new Response(null, { status: 204 });
    },
    confirm: () => new Response(null, { status: 204 }),
    me: () => Response.json({ ...ada, pendingEmail }),
    request: async (request) => {
      const body = await request.clone().text();
      ({ newEmail: pendingEmail } = await Effect.runPromise(decodeRequest(body)));

      return new Response(null, { status: 202 });
    },
  };

  async function handler(request: Request): Promise<Response> {
    const endpoint = endpointOf(request);

    if (endpoint === undefined) return new Response(null, { status: 404 });

    const text = request.method === "POST" ? await request.clone().text() : "";
    requests.push({ body: text === "" ? undefined : JSON.parse(text), endpoint });

    return await (overrides[endpoint] ?? answer[endpoint])(request);
  }

  function sent(endpoint: Endpoint) {
    return requests.flatMap((request) => (request.endpoint === endpoint ? [request.body] : []));
  }

  return { handler, overrides, sent };
}

describe("the email settings page", () => {
  function newEmail() {
    return page.getByRole("textbox", { name: "New email" });
  }

  function currentPassword() {
    return page.getByLabelText("Current password");
  }

  function send() {
    return page.getByRole("button", { name: "Send the link" });
  }

  function cancel() {
    return page.getByRole("button", { name: "Cancel the change" });
  }

  async function open(api = emailChangeApi()) {
    await renderApp("/app/settings/email", { api: api.handler, currentUser: ada });

    return api;
  }

  async function ask(email: string) {
    await newEmail().fill(email);
    await currentPassword().fill(password);
    await send().click();
  }

  it("shows the current email, and no pending change", async () => {
    expect.hasAssertions();

    await open();

    await expect.element(page.getByRole("main").getByText("ada@example.com")).toBeInTheDocument();
    await expect.element(cancel()).not.toBeInTheDocument();
  });

  it("asks for the change as the contract spells it, then says where the link went", async () => {
    expect.hasAssertions();

    const api = await open();

    await ask("  New.Ada@Example.COM ");

    await expect
      .element(page.getByRole("status").filter({ hasText: "Check your inbox" }))
      .toMatchTextContent("Check your inbox at new.ada@example.com");
    await expect.element(newEmail()).toHaveValue("");
    await expect.element(currentPassword()).toHaveValue("");
    expect(api.sent("request")).toStrictEqual([{ newEmail: "new.ada@example.com", password }]);
  });

  it("cancels the pending change", async () => {
    expect.hasAssertions();

    const api = await open();
    await ask("new.ada@example.com");

    await cancel().click();

    await expect.element(cancel()).not.toBeInTheDocument();
    expect(api.sent("cancel")).toHaveLength(1);
  });

  it("marks the current password invalid when it is wrong, and focuses it", async () => {
    expect.hasAssertions();

    const api = emailChangeApi();
    api.overrides.request = () => Response.json({ _tag: "WrongPassword" }, { status: 400 });
    await open(api);

    await ask("new.ada@example.com");

    await expect.element(currentPassword()).toHaveAttribute("aria-invalid", "true");
    await expect.element(currentPassword()).toHaveFocus();
    await expect
      .element(currentPassword())
      .toHaveAccessibleDescription("To make sure it is you. This is not your current password.");
    await expect.element(newEmail()).not.toHaveAttribute("aria-invalid", "true");
    await expect.element(cancel()).not.toBeInTheDocument();
  });

  it("marks the new email invalid when an account has it, and focuses it", async () => {
    expect.hasAssertions();

    const api = emailChangeApi();
    api.overrides.request = () => Response.json({ _tag: "EmailAlreadyTaken" }, { status: 409 });
    await open(api);

    await ask("grace@example.com");

    await expect.element(newEmail()).toHaveAttribute("aria-invalid", "true");
    await expect.element(newEmail()).toHaveFocus();
    await expect
      .element(newEmail())
      .toHaveAccessibleDescription(
        "We send it a link: your email changes once you open it. This email cannot be yours: an account has it.",
      );
  });

  it("says how long to wait when too many changes were asked for", async () => {
    expect.hasAssertions();

    const api = emailChangeApi();
    api.overrides.request = () =>
      Response.json({ _tag: "TooManyAttempts", retryAfter: 120 }, { status: 429 });
    await open(api);

    await ask("new.ada@example.com");

    await expect
      .element(page.getByText("Too many attempts. Try again in 2 minutes.").first())
      .toBeVisible();
    await expect.element(currentPassword()).not.toHaveAttribute("aria-invalid", "true");
    await expect.element(cancel()).not.toBeInTheDocument();
  });
});

describe("the confirm email page", () => {
  function confirm() {
    return page.getByRole("button", { name: "Confirm this email" });
  }

  async function open(api = emailChangeApi(), search = "?token=token-from-the-mail") {
    const { router } = await renderApp(`/confirm-email${search}`, {
      api: api.handler,
      currentUser: ada,
    });

    return { api, router };
  }

  it("sends the token of the link, then leads to the email settings", async () => {
    expect.hasAssertions();

    const { api, router } = await open();

    await confirm().click();

    await expect.poll(() => router.state.location.pathname).toBe("/app/settings/email");
    expect(api.sent("confirm")).toStrictEqual([{ token: "token-from-the-mail" }]);
  });

  it("says the link has expired, and leads to ask for a new one", async () => {
    expect.hasAssertions();

    const api = emailChangeApi();
    api.overrides.confirm = () => Response.json({ _tag: "ExpiredLink" }, { status: 410 });
    const { router } = await open(api);

    await confirm().click();

    await expect
      .element(page.getByRole("status").filter({ hasText: "This link has expired" }))
      .toMatchTextContent("This link has expired or was already used");
    await expect
      .element(page.getByRole("link", { name: "Ask for a new link" }))
      .toHaveAttribute("href", "/app/settings/email");
    expect(router.state.location.pathname).toBe("/confirm-email");
  });

  it("says another account took the email meanwhile", async () => {
    expect.hasAssertions();

    const api = emailChangeApi();
    api.overrides.confirm = () => Response.json({ _tag: "EmailAlreadyTaken" }, { status: 409 });
    const { router } = await open(api);

    await confirm().click();

    await expect
      .element(page.getByRole("alert").filter({ hasText: "Another account" }))
      .toMatchTextContent("Another account has taken this email since you asked for it.");
    expect(router.state.location.pathname).toBe("/confirm-email");
  });

  it("says the link has expired when it carries no token", async () => {
    expect.hasAssertions();

    const api = emailChangeApi();
    await open(api, "");

    await expect
      .element(page.getByRole("status").filter({ hasText: "This link has expired" }))
      .toMatchTextContent("This link has expired or was already used");
    await expect.element(confirm()).not.toBeInTheDocument();
    expect(api.sent("confirm")).toStrictEqual([]);
  });
});
