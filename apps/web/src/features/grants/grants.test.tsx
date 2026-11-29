import { Grant } from "@quack/contracts/grants/grant";
import type { GrantId } from "@quack/contracts/grants/grant";
import { Effect, Schema } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { createOverrides, failed } from "#/testing/overrides.ts";
import type { Overrides } from "#/testing/overrides.ts";
import { renderApp } from "#/testing/render-app.tsx";
import type { ApiHandler, RenderedApp } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

const hour = 60 * 60 * 1000;

const day = 24 * hour;

function ago(ms: number): string {
  return new Date(Date.now() - ms).toISOString();
}

function ahead(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

function grant(
  id: typeof GrantId.Encoded,
  name: string,
  fields: Partial<typeof Grant.Encoded> = {},
): typeof Grant.Encoded {
  return {
    aiClient: { host: `${id}.example.com`, id: `https://${id}.example.com/client.json`, name },
    expiresAt: ahead(29 * day),
    id,
    lastUsedAt: ago(2 * hour),
    loopbackOnly: false,
    permissions: ["todos:list"],
    ...fields,
  };
}

const claude = grant("claude", "Claude", {
  permissions: ["todos:list", "todos:write", "todos:delete"],
});

const agent = grant("agent", "My Agent", { lastUsedAt: null, loopbackOnly: true });

type Endpoint = "list" | "changePermissions" | "revoke";

function endpointOf(request: ReadonlyRequest): Endpoint | undefined {
  if (!new URL(request.url).pathname.startsWith("/api/grants")) return undefined;

  if (request.method === "PATCH") return "changePermissions";

  if (request.method === "DELETE") return "revoke";

  return "list";
}

function idOf(request: ReadonlyRequest): string | undefined {
  return new URL(request.url).pathname.split("/").at(-1);
}

interface SentRequest {
  readonly endpoint: Endpoint;
  readonly id: string | undefined;
  readonly body: unknown;
}

interface GrantsApi extends Overrides<Endpoint> {
  readonly handler: ApiHandler;
  readonly sent: (endpoint: Endpoint) => readonly SentRequest[];
}

const PermissionsChange = Schema.Struct({ permissions: Grant.fields.permissions });

const decodeChange = Schema.decodeEffect(Schema.fromJsonString(PermissionsChange));

/**
 * The Grants of the API, kept in memory: a PATCH narrows one and a DELETE removes it. A test replaces how one endpoint
 * answers with `override`, and reads what the page sent with `sent`.
 */
function grantsApi(...initial: readonly (typeof Grant.Encoded)[]): GrantsApi {
  let listed = [...initial];

  const requests: SentRequest[] = [];

  const overrides = createOverrides<Endpoint>();

  const answer: Record<Endpoint, ApiHandler> = {
    changePermissions: async (request) => {
      const body = await request.clone().text();
      const { permissions } = await Effect.runPromise(decodeChange(body));

      const found = listed.find((each) => each.id === idOf(request));

      if (found === undefined) return new Response(null, { status: 404 });

      const narrowed = { ...found, permissions };
      listed = listed.with(listed.indexOf(found), narrowed);

      return Response.json(narrowed);
    },
    list: () => Response.json(listed),
    revoke: (request) => {
      listed = listed.filter((each) => each.id !== idOf(request));

      return new Response(null, { status: 204 });
    },
  };

  async function handler(request: ReadonlyRequest): Promise<Response> {
    const endpoint = endpointOf(request);

    if (endpoint === undefined) return new Response(null, { status: 404 });

    const text = await request.clone().text();
    requests.push({
      body: text === "" ? undefined : JSON.parse(text),
      endpoint,
      id: idOf(request),
    });

    return await (overrides.answerOf(endpoint) ?? answer[endpoint])(request);
  }

  function sent(endpoint: Endpoint): readonly SentRequest[] {
    return requests.filter((request) => request.endpoint === endpoint);
  }

  return { ...overrides, handler, sent };
}

async function visit(api: GrantsApi): Promise<RenderedApp> {
  return await renderApp("/app/settings/ai-clients", { api: api.handler });
}

function entry(name: string): Locator {
  return page.getByRole("listitem", { name });
}

function editButton(name: string): Locator {
  return page.getByRole("button", { name: `Edit ${name}'s permissions` });
}

const chatgpt = grant("chatgpt", "ChatGPT", {
  // An hour over: the days are rounded, and the test takes some time.
  expiresAt: ahead(3 * day + hour),
  lastUsedAt: ago(26 * day),
});

function group(name: string): Locator {
  return page.getByRole("region", { name });
}

describe("the AI Clients page", () => {
  it("says it is loading while the Grants are on their way", async () => {
    expect.hasAssertions();

    const api = grantsApi();
    const response = Promise.withResolvers<Response>();
    api.override("list", async () => await response.promise);

    await visit(api);

    await expect
      .element(page.getByRole("status").filter({ hasText: "Loading AI Clients" }))
      .toHaveTextContent("Loading AI Clients…");
    response.resolve(Response.json([]));
  });

  it("explains how an AI Client gets access when none has any", async () => {
    expect.hasAssertions();

    await visit(grantsApi());

    await expect.element(page.getByText("No AI Client can act for you yet")).toBeVisible();
    await expect
      .element(page.getByText(`${globalThis.location.origin}/api/mcp`, { exact: true }))
      .toBeVisible();
    await expect.element(page.getByText(/then approve/u)).toBeVisible();
  });

  it("puts the Grants that need a look above the active ones, each saying why", async () => {
    expect.hasAssertions();

    await visit(grantsApi(claude, agent, chatgpt));

    await expect.element(group("Needs a look")).toBeVisible();

    expect(
      page
        .getByRole("main")
        .getByRole("heading", { level: 2 })
        .elements()
        .map((heading) => heading.textContent),
    ).toStrictEqual(["Needs a look", "Active"]);

    const flagged = group("Needs a look").getByRole("listitem", { name: /./u });
    expect(flagged.elements().map((each) => each.getAttribute("aria-label"))).toStrictEqual([
      "My Agent",
      "ChatGPT",
    ]);
    await expect
      .element(entry("My Agent").getByText("Runs on this machine", { exact: true }))
      .toBeVisible();
    await expect
      .element(entry("ChatGPT").getByText("Expires in 3 days if unused", { exact: true }))
      .toBeVisible();

    await expect.element(group("Active").getByRole("listitem", { name: "Claude" })).toBeVisible();
    expect(
      entry("Claude")
        .getByText(/Runs on this machine|Expires/u)
        .elements(),
    ).toStrictEqual([]);
  });

  it("says a Grant expired, rather than when, once its end is past", async () => {
    expect.hasAssertions();

    const gone = grant("gone", "Gone", { expiresAt: ago(2 * 60 * 1000) });

    await visit(grantsApi(gone));

    await expect.element(entry("Gone").getByText("Expired", { exact: true })).toBeVisible();
  });

  it("shows only the active group when no Grant needs a look", async () => {
    expect.hasAssertions();

    await visit(grantsApi(claude));

    await expect.element(group("Active")).toBeVisible();
    expect(group("Needs a look").elements()).toStrictEqual([]);
  });

  it("shows who each AI Client says it is, where it is verified to come from, and when it was used", async () => {
    expect.hasAssertions();

    await visit(grantsApi(claude, agent));

    await expect.element(entry("Claude")).toMatchTextContent(/Claude\s*from claude\.example\.com/u);
    await expect.element(entry("Claude").getByText("Used 2 hours ago")).toBeVisible();
    await expect.element(entry("My Agent").getByText("Never used yet")).toBeVisible();
  });

  it("names each Permission as the consent page does, deleting in the destructive style", async () => {
    expect.hasAssertions();

    await visit(grantsApi(claude));
    await expect.element(entry("Claude")).toBeVisible();

    const badges = entry("Claude").getByRole("list", { name: "Permissions" }).getByRole("listitem");
    expect(badges.elements().map((badge) => badge.textContent)).toStrictEqual([
      "todos:list",
      "todos:write",
      "todos:delete",
    ]);
    expect(
      entry("Claude").getByText("todos:delete").element().closest<HTMLElement>("[data-variant]")
        ?.dataset["variant"],
    ).toBe("destructive");
    expect(
      entry("Claude").getByText("todos:list").element().closest<HTMLElement>("[data-variant]")
        ?.dataset["variant"],
    ).not.toBe("destructive");
  });

  it("offers to try again when the Grants cannot be loaded", async () => {
    expect.hasAssertions();

    const api = grantsApi(claude);
    api.override("list", failed);
    await visit(api);

    await expect
      .element(page.getByRole("alert").getByText("Could not load your AI Clients"))
      .toBeVisible();

    api.restore("list");
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.element(entry("Claude")).toBeVisible();
  });
});

describe("editing the Permissions of a Grant", () => {
  async function editing(api: GrantsApi, name: string): Promise<void> {
    await visit(api);
    await editButton(name).click();
  }

  it("lists every Permission a Grant may hold to edit, those it holds ticked", async () => {
    expect.hasAssertions();

    await editing(grantsApi(agent), "My Agent");

    const dialog = page.getByRole("dialog", { name: "Edit My Agent's permissions" });
    await expect.element(dialog.getByRole("checkbox", { name: "todos:list" })).toBeChecked();
    await expect.element(dialog.getByRole("checkbox", { name: "todos:write" })).not.toBeChecked();
    await expect.element(dialog.getByRole("checkbox", { name: "todos:delete" })).not.toBeChecked();
  });

  it("reviews nothing unchanged, and never none: revoking covers that", async () => {
    expect.hasAssertions();

    await editing(grantsApi(agent), "My Agent");
    const review = page.getByRole("button", { name: "Review" });

    await expect.element(review).toBeDisabled();
    await page.getByRole("checkbox", { name: "todos:list" }).click();
    await expect.element(review).toBeDisabled();
    await page.getByRole("checkbox", { name: "todos:write" }).click();
    await expect.element(review).toBeEnabled();
  });

  it("states what the AI Client gains and loses, and makes every change at once on confirm", async () => {
    expect.hasAssertions();

    const api = grantsApi(
      grant("claude", "Claude", { permissions: ["todos:list", "todos:write"] }),
    );

    await editing(api, "Claude");

    await page.getByRole("checkbox", { name: "todos:write" }).click();
    await page.getByRole("checkbox", { name: "todos:delete" }).click();
    await page.getByRole("button", { name: "Review" }).click();

    const review = page.getByRole("dialog", { name: "Change Claude's permissions?" });
    await expect
      .element(review)
      .toHaveAccessibleDescription(
        "Claude gains todos:delete and loses todos:write, from its next call.",
      );
    // Each Permission as the entry shows it: a badge, in the destructive style for a delete.
    expect(
      [...review.element().querySelectorAll<HTMLElement>("[data-variant]")].map((badge) => [
        badge.textContent,
        badge.dataset["variant"],
      ]),
    ).toStrictEqual([
      ["todos:delete", "destructive"],
      ["todos:write", "secondary"],
    ]);
    expect(api.sent("changePermissions")).toStrictEqual([]);

    await review.getByRole("button", { name: "Confirm" }).click();

    await expect.element(review).not.toBeInTheDocument();
    const badges = entry("Claude").getByRole("list", { name: "Permissions" }).getByRole("listitem");
    await expect
      .poll(() => badges.elements().map((badge) => badge.textContent))
      .toEqual(["todos:list", "todos:delete"]);
    await expect.element(editButton("Claude")).toHaveFocus();

    expect(api.sent("changePermissions")).toStrictEqual([
      {
        body: { permissions: ["todos:list", "todos:delete"] },
        endpoint: "changePermissions",
        id: "claude",
      },
    ]);
  });

  it("goes back from the review to the choice, as it was left", async () => {
    expect.hasAssertions();

    await editing(grantsApi(agent), "My Agent");
    await page.getByRole("checkbox", { name: "todos:write" }).click();
    await page.getByRole("button", { name: "Review" }).click();

    await page.getByRole("dialog").getByRole("button", { exact: true, name: "Back" }).click();

    await expect.element(page.getByRole("checkbox", { name: "todos:list" })).toBeChecked();
    await expect.element(page.getByRole("checkbox", { name: "todos:write" })).toBeChecked();
  });

  it("cannot change the choice while reviewing it", async () => {
    expect.hasAssertions();

    await editing(grantsApi(agent), "My Agent");
    await page.getByRole("checkbox", { name: "todos:write" }).click();

    await page.getByRole("button", { name: "Review" }).click();

    await expect
      .element(page.getByRole("dialog", { name: "Change My Agent's permissions?" }))
      .toBeVisible();
    expect(page.getByRole("checkbox").elements()).toStrictEqual([]);
  });

  it("changes nothing on cancel, and gives the focus back", async () => {
    expect.hasAssertions();

    const api = grantsApi(agent);
    await editing(api, "My Agent");
    await page.getByRole("checkbox", { name: "todos:write" }).click();

    await page.getByRole("button", { name: "Cancel" }).click();

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(editButton("My Agent")).toHaveFocus();
    expect(api.sent("changePermissions")).toStrictEqual([]);
  });

  it("opens again on what the Grant holds, whatever was ticked and left", async () => {
    expect.hasAssertions();

    await editing(grantsApi(agent), "My Agent");
    await page.getByRole("checkbox", { name: "todos:write" }).click();
    await page.getByRole("button", { name: "Review" }).click();
    await userEvent.keyboard("{Escape}");

    // Read at once: the dialog stays in the page while it fades out, and should still show the step it closed on.
    const leaving = document.querySelector('[role="dialog"]');
    expect(leaving?.textContent).toContain("Confirm");
    expect(leaving?.querySelector('[role="checkbox"]')).toBeNull();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    await editButton("My Agent").click();

    await expect.element(page.getByRole("checkbox", { name: "todos:list" })).toBeChecked();
    await expect.element(page.getByRole("checkbox", { name: "todos:write" })).not.toBeChecked();
  });

  it("says when the change cannot be made, and keeps the review open to try again", async () => {
    expect.hasAssertions();

    const api = grantsApi(agent);
    api.override("changePermissions", failed);
    await editing(api, "My Agent");
    await page.getByRole("checkbox", { name: "todos:write" }).click();
    await page.getByRole("button", { name: "Review" }).click();

    await page.getByRole("button", { name: "Confirm" }).click();

    await expect
      .element(page.getByRole("dialog").getByRole("alert"))
      .toHaveTextContent("Could not change My Agent's permissions. Try again.");
    await expect.element(page.getByRole("button", { name: "Confirm" })).toBeEnabled();
  });
});

describe("revoking a Grant", () => {
  it("offers to revoke each AI Client on its own, and never all at once", async () => {
    expect.hasAssertions();

    await visit(grantsApi(claude, agent));

    await expect.element(page.getByRole("button", { name: "Revoke Claude" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Revoke My Agent" })).toBeVisible();
    expect(page.getByRole("button", { name: /revoke all/iu }).elements()).toStrictEqual([]);
  });

  it("asks before revoking, stating the consequence, and keeps the access on cancel", async () => {
    expect.hasAssertions();

    const api = grantsApi(claude);
    await visit(api);
    const revoke = page.getByRole("button", { name: "Revoke Claude" });

    await revoke.click();

    const dialog = page.getByRole("alertdialog", { name: "Revoke Claude's access?" });
    await expect.element(dialog).toBeVisible();
    await expect
      .element(dialog)
      .toHaveAccessibleDescription(
        "Claude loses todos:list, todos:write, and todos:delete at once. To act for you again, it has to ask for your consent.",
      );
    await expect.element(dialog.getByRole("button", { name: "Keep access" })).toHaveFocus();

    await userEvent.keyboard("{Escape}");

    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(revoke).toHaveFocus();
    expect(api.sent("revoke")).toStrictEqual([]);
  });

  it("revokes the Grant on confirm, and lists it no more", async () => {
    expect.hasAssertions();

    const api = grantsApi(claude, agent);
    await visit(api);

    await page.getByRole("button", { name: "Revoke Claude" }).click();
    await page.getByRole("button", { name: "Revoke access" }).click();

    await expect.element(entry("Claude")).not.toBeInTheDocument();
    await expect.element(entry("My Agent")).toBeVisible();
    expect(api.sent("revoke").map(({ id }) => id)).toStrictEqual(["claude"]);
  });

  it("moves focus to the next AI Client once one is revoked, so it is not lost", async () => {
    expect.hasAssertions();

    await visit(grantsApi(agent, claude));

    await page.getByRole("button", { name: "Revoke My Agent" }).click();
    await page.getByRole("button", { name: "Revoke access" }).click();

    await expect.element(entry("My Agent")).not.toBeInTheDocument();
    // The first control of the next entry.
    await expect.element(editButton("Claude")).toHaveFocus();
  });

  it("says when a Grant cannot be revoked, and keeps it", async () => {
    expect.hasAssertions();

    const api = grantsApi(claude);
    api.override("revoke", failed);
    await visit(api);

    await page.getByRole("button", { name: "Revoke Claude" }).click();
    await page.getByRole("button", { name: "Revoke access" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect
      .element(dialog.getByRole("alert"))
      .toHaveTextContent("Could not revoke Claude. Try again.");
    await userEvent.keyboard("{Escape}");
    await expect.element(entry("Claude")).toBeVisible();
  });
});
