import { brand } from "@quack/brand/brand";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { createOverrides, failed } from "#/testing/overrides.ts";
import type { Overrides } from "#/testing/overrides.ts";
import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler } from "#/testing/render-app.tsx";
import { said } from "#/testing/said.ts";

vi.setConfig({ testTimeout: 15_000 });

const profile = {
  avatarUrl: null,
  country: null,
  firstName: "Ada",
  jobTitle: "",
  lastName: "Lovelace",
  team: null,
};

const newcomer = testUser({ email: "ada@example.com", onboardedAt: null });

/** A Profile does not make a User onboarded: an Admin may have filled it in before they signed in. */
const notYetOnboarded = testUser({ email: "ada@example.com", onboardedAt: null, profile });

const endpoints = {
  "/api/me/onboarding": "onboard",
  "/api/sign-out": "signOut",
  "/api/todos": "todos",
} as const;

type Endpoint = (typeof endpoints)[keyof typeof endpoints];

interface SentRequest {
  readonly endpoint: Endpoint;
  readonly method: string;
  readonly body: unknown;
}

interface OnboardingApi extends Overrides<Endpoint> {
  readonly handler: ApiHandler;
  readonly sent: (endpoint: Endpoint) => readonly SentRequest[];
}

/**
 * The API of the page: the Current User has no todos, and onboarding gives back the User with their Profile. A test
 * replaces how one endpoint answers with `override`, and reads what was sent with `sent`.
 */
function onboardingApi(): OnboardingApi {
  const requests: SentRequest[] = [];

  const overrides = createOverrides<Endpoint>();

  const answer: Record<Endpoint, ApiHandler> = {
    onboard: () => Response.json({ ...newcomer, onboardedAt: "2026-01-01T00:05:00.000Z", profile }),
    signOut: () => new Response(null, { status: 204 }),
    todos: () => Response.json([]),
  };

  async function handler(request: ReadonlyRequest): Promise<Response> {
    const path = new URL(request.url).pathname;
    const endpoint = new Map(Object.entries(endpoints)).get(path);

    if (endpoint === undefined) return new Response(null, { status: 404 });

    const body = await request.clone().text();
    requests.push({
      body: body === "" ? undefined : JSON.parse(body),
      endpoint,
      method: request.method,
    });

    return await (overrides.answerOf(endpoint) ?? answer[endpoint])(request);
  }

  function sent(endpoint: Endpoint): readonly SentRequest[] {
    return requests.filter((request) => request.endpoint === endpoint);
  }

  return { ...overrides, handler, sent };
}

const api = onboardingApi().handler;

function firstName(): Locator {
  return page.getByRole("textbox", { name: "First name" });
}

function lastName(): Locator {
  return page.getByRole("textbox", { name: "Last name" });
}

function getStarted(): Locator {
  return page.getByRole("button", { name: "Get started" });
}

function todosPage(): Locator {
  return page.getByRole("textbox", { name: "New todo" });
}

describe("the onboarding", () => {
  it("is not shown to an onboarded User, who sees their page", async () => {
    expect.hasAssertions();

    await renderApp("/app", { api, currentUser: testUser({ profile }) });

    await expect.element(todosPage()).toBeVisible();
    expect(page.getByRole("dialog").elements()).toStrictEqual([]);
  });

  it("keeps the page out of reach of a User with no Profile", async () => {
    expect.hasAssertions();

    await renderApp("/app", { api, currentUser: newcomer });

    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByText("Signed in as ada@example.com")).toBeVisible();
    // The dialog makes the rest of the page inert, which the accessibility tree of a query still lists.
    const behind = todosPage().element();
    await expect.poll(() => behind.matches(":is([inert], [inert] *)")).toBe(true);
  });

  it("keeps the page out of reach of a User with a Profile who has not completed it", async () => {
    expect.hasAssertions();

    await renderApp("/app", { api, currentUser: notYetOnboarded });

    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  it("leaves the User on their page once onboarded", async () => {
    expect.hasAssertions();

    await renderApp("/app", { api, currentUser: newcomer });
    await firstName().fill("Ada");
    await lastName().fill("Lovelace");

    await getStarted().click();

    await expect.poll(() => page.getByRole("dialog").elements()).toEqual([]);
    await expect.element(todosPage()).toBeVisible();
    expect(todosPage().element().matches(":is([inert], [inert] *)")).toBe(false);
  });

  it("opens on the first name, in a dialog named by its title", async () => {
    expect.hasAssertions();

    await renderApp("/app", { api, currentUser: newcomer });

    await expect
      .element(page.getByRole("dialog", { name: `Welcome to ${brand.name}` }))
      .toBeVisible();
    await expect.element(firstName()).toHaveFocus();
  });

  it("has Get started as its main action and Sign out as a secondary one", async () => {
    expect.hasAssertions();

    await renderApp("/app", { api, currentUser: newcomer });
    const footerButtons = page.getByRole("dialog").getByRole("button");

    expect(footerButtons.elements().map((button) => button.textContent)).toStrictEqual([
      "Sign out",
      "Get started",
    ]);
    await expect.element(getStarted()).toHaveAttribute("type", "submit");
    await expect.element(page.getByText("Signed in as ada@example.com")).toBeVisible();
  });

  it("signs out to the sign-in page", async () => {
    expect.hasAssertions();

    const onboarding = onboardingApi();

    const { router } = await renderApp("/app", {
      api: onboarding.handler,
      currentUser: newcomer,
    });

    await page.getByRole("button", { name: "Sign out" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/sign-in");
    expect(onboarding.sent("signOut")).toHaveLength(1);
  });

  it("stays open on Escape", async () => {
    expect.hasAssertions();

    await renderApp("/app", { api, currentUser: newcomer });

    await userEvent.keyboard("{Escape}");

    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  it("reports a missing name on its field, and sends nothing", async () => {
    expect.hasAssertions();

    const onboarding = onboardingApi();
    await renderApp("/app", { api: onboarding.handler, currentUser: newcomer });

    await firstName().fill("Ada");
    await getStarted().click();

    await expect.element(lastName()).toHaveFocus();
    await expect.element(lastName()).toHaveAccessibleDescription("Name is required");
    expect(onboarding.sent("onboard")).toStrictEqual([]);
  });

  it("saves the name as the contract spells it, then hands over the User", async () => {
    expect.hasAssertions();

    const onboarding = onboardingApi();
    await renderApp("/app", { api: onboarding.handler, currentUser: newcomer });

    await firstName().fill(" Ada ");
    await lastName().fill("Lovelace");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => page.getByRole("dialog").elements()).toEqual([]);
    expect(onboarding.sent("onboard")).toStrictEqual([
      {
        body: { firstName: "Ada", lastName: "Lovelace" },
        endpoint: "onboard",
        method: "POST",
      },
    ]);
  });

  it("says that the name could not be saved, and keeps it", async () => {
    expect.hasAssertions();

    const onboarding = onboardingApi();
    onboarding.override("onboard", failed);
    await renderApp("/app", { api: onboarding.handler, currentUser: newcomer });

    await firstName().fill("Ada");
    await lastName().fill("Lovelace");
    await userEvent.keyboard("{Enter}");

    await expect.poll(said).toContain("Could not save your name. Try again.");
    await expect.element(firstName()).toHaveValue("Ada");
    await expect.element(page.getByRole("dialog")).toBeVisible();
  });
});
