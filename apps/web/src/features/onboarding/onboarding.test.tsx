import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { type ApiHandler, renderApp, testUser } from "#/testing/render-app.tsx";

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

const api: ApiHandler = (request) => {
  const { pathname } = new URL(request.url);

  if (pathname === "/api/todos") return Response.json([]);

  if (pathname === "/api/me/onboarding") {
    return Response.json({ ...newcomer, onboardedAt: "2026-01-01T00:05:00.000Z", profile });
  }

  return new Response(null, { status: 404 });
};

const todosPage = () => page.getByRole("textbox", { name: "New todo" });

describe("the onboarding", () => {
  it("is not shown to an onboarded User, who sees their page", async () => {
    await renderApp("/app", { api, currentUser: testUser({ profile }) });

    await expect.element(todosPage()).toBeVisible();
    expect(page.getByRole("dialog").elements()).toEqual([]);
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
    await page.getByRole("textbox", { name: "First name" }).fill("Ada");
    await page.getByRole("textbox", { name: "Last name" }).fill("Lovelace");

    await page.getByRole("button", { name: "Get started" }).click();

    await expect.poll(() => page.getByRole("dialog").elements()).toEqual([]);
    await expect.element(todosPage()).toBeVisible();
    expect(todosPage().element().matches(":is([inert], [inert] *)")).toBe(false);
  });
});
