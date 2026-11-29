import { brand } from "@quack/brand/brand";
import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler } from "#/testing/render-app.tsx";

const profile = {
  firstName: "Ada",
  lastName: "Lovelace",
  avatarUrl: null,
  jobTitle: "",
  team: null,
  country: null,
};

const newcomer = testUser({ email: "ada@example.com", onboardedAt: null });

/** A Profile does not make a User onboarded: an Admin may have filled it in before they signed in. */
const notYetOnboarded = testUser({ email: "ada@example.com", onboardedAt: null, profile });

const endpoints = {
  "/api/todos": "todos",
  "/api/me/onboarding": "onboard",
  "/api/sign-out": "signOut",
} as const;

type Endpoint = (typeof endpoints)[keyof typeof endpoints];

/**
 * The API of the page: the Current User has no todos, and onboarding gives back the User with their Profile. A test
 * replaces how one endpoint answers in `overrides`, and reads what was sent with `sent`.
 */
const onboardingApi = () => {
  const requests: {
    readonly endpoint: Endpoint;
    readonly method: string;
    readonly body: unknown;
  }[] = [];

  const overrides: Partial<Record<Endpoint, ApiHandler>> = {};

  const answer: Record<Endpoint, ApiHandler> = {
    todos: () => Response.json([]),
    onboard: () => Response.json({ ...newcomer, onboardedAt: "2026-01-01T00:05:00.000Z", profile }),
    signOut: () => new Response(null, { status: 204 }),
  };

  const handler: ApiHandler = async (request) => {
    const path = new URL(request.url).pathname;
    const endpoint = Object.entries(endpoints).find(([known]) => known === path)?.[1];

    if (endpoint === undefined) return new Response(null, { status: 404 });

    const body = request.method === "POST" ? await request.clone().text() : "";
    requests.push({
      endpoint,
      method: request.method,
      body: body === "" ? undefined : JSON.parse(body),
    });

    return (overrides[endpoint] ?? answer[endpoint])(request);
  };

  const sent = (endpoint: Endpoint) => requests.filter((request) => request.endpoint === endpoint);

  return { handler, overrides, sent };
};

const api = onboardingApi().handler;

const said = () =>
  page
    .getByRole("status")
    .elements()
    .map((status) => status.textContent);

const firstName = () => page.getByRole("textbox", { name: "First name" });
const lastName = () => page.getByRole("textbox", { name: "Last name" });
const getStarted = () => page.getByRole("button", { name: "Get started" });

const todosPage = () => page.getByRole("textbox", { name: "New todo" });

describe("the onboarding", () => {
  it("is not shown to an onboarded User, who sees their page", async () => {
    await renderApp("/app", { api, currentUser: testUser({ profile }) });

    await expect.element(todosPage()).toBeVisible();
    expect(page.getByRole("dialog").elements()).toStrictEqual([]);
  });

  it("keeps the page out of reach of a User with no Profile", async () => {
    await renderApp("/app", { api, currentUser: newcomer });

    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByText("Signed in as ada@example.com")).toBeVisible();
    // The dialog makes the rest of the page inert, which the accessibility tree of a query still lists.
    const behind = todosPage().element();
    await expect.poll(() => behind.matches(":is([inert], [inert] *)")).toBe(true);
  });

  it("keeps the page out of reach of a User with a Profile who has not completed it", async () => {
    await renderApp("/app", { api, currentUser: notYetOnboarded });

    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  it("leaves the User on their page once onboarded", async () => {
    await renderApp("/app", { api, currentUser: newcomer });
    await firstName().fill("Ada");
    await lastName().fill("Lovelace");

    await getStarted().click();

    await expect.poll(() => page.getByRole("dialog").elements()).toEqual([]);
    await expect.element(todosPage()).toBeVisible();
    expect(todosPage().element().matches(":is([inert], [inert] *)")).toBe(false);
  });

  it("opens on the first name, in a dialog named by its title", async () => {
    await renderApp("/app", { api, currentUser: newcomer });

    await expect
      .element(page.getByRole("dialog", { name: `Welcome to ${brand.name}` }))
      .toBeVisible();
    await expect.element(firstName()).toHaveFocus();
  });

  it("has Get started as its main action and Sign out as a secondary one", async () => {
    await renderApp("/app", { api, currentUser: newcomer });
    const footer = page.getByRole("dialog").element().querySelector("[data-slot=dialog-footer]");

    expect(
      Array.from(footer?.querySelectorAll("button") ?? [], (button) => button.textContent),
    ).toStrictEqual(["Sign out", "Get started"]);
    await expect.element(getStarted()).toHaveAttribute("type", "submit");
    await expect.element(page.getByText("Signed in as ada@example.com")).toBeVisible();
  });

  it("signs out to the sign-in page", async () => {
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
    await renderApp("/app", { api, currentUser: newcomer });

    await userEvent.keyboard("{Escape}");

    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  it("reports a missing name on its field, and sends nothing", async () => {
    const onboarding = onboardingApi();
    await renderApp("/app", { api: onboarding.handler, currentUser: newcomer });

    await firstName().fill("Ada");
    await getStarted().click();

    await expect.element(lastName()).toHaveFocus();
    await expect.element(lastName()).toHaveAccessibleDescription("Name is required");
    expect(onboarding.sent("onboard")).toStrictEqual([]);
  });

  it("saves the name as the contract spells it, then hands over the User", async () => {
    const onboarding = onboardingApi();
    await renderApp("/app", { api: onboarding.handler, currentUser: newcomer });

    await firstName().fill(" Ada ");
    await lastName().fill("Lovelace");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => page.getByRole("dialog").elements()).toEqual([]);
    expect(onboarding.sent("onboard")).toStrictEqual([
      {
        endpoint: "onboard",
        method: "POST",
        body: { firstName: "Ada", lastName: "Lovelace" },
      },
    ]);
  });

  it("says that the name could not be saved, and keeps it", async () => {
    const onboarding = onboardingApi();
    onboarding.overrides.onboard = () => new Response(null, { status: 500 });
    await renderApp("/app", { api: onboarding.handler, currentUser: newcomer });

    await firstName().fill("Ada");
    await lastName().fill("Lovelace");
    await userEvent.keyboard("{Enter}");

    await expect.poll(said).toContain("Could not save your name. Try again.");
    await expect.element(firstName()).toHaveValue("Ada");
    await expect.element(page.getByRole("dialog")).toBeVisible();
  });
});
