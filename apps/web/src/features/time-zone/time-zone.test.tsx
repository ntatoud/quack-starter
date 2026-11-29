import type { User } from "@quack/contracts/identity/user";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { currentUserQueryOptions } from "#/features/identity/index.ts";
import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

const ada = testUser({ email: "ada@quack.dev", id: "user-ada", timeZone: "Europe/Paris" });

/** The time zone of the Current User, kept in memory: a test replaces how it answers in `overrides`. */
function timeZoneApi(user: typeof User.Encoded) {
  const requests: { readonly method: string; readonly url: URL; readonly body: unknown }[] = [];

  const overrides: Partial<Record<"update", ApiHandler>> = {};

  async function handler(request: Request): Promise<Response> {
    requests.push({
      body: await request.clone().json(),
      method: request.method,
      url: new URL(request.url),
    });

    if (overrides.update !== undefined) return await overrides.update(request);

    return Response.json({ ...user, ...(await request.json()) });
  }

  function sent() {
    return requests.filter((request) => request.url.pathname === "/api/me/time-zone");
  }

  return { handler, overrides, sent };
}

async function open() {
  const api = timeZoneApi(ada);
  const app = await renderApp("/app/settings/profile", { api: api.handler, currentUser: ada });

  return {
    ...app,
    api,
    // The page holds the form of the Profile before this one.
    save: page.getByRole("button", { name: "Save" }).last(),
    timeZone: page.getByRole("combobox", { name: "Time zone" }),
  };
}

function said() {
  return page
    .getByRole("status")
    .elements()
    .map((status) => status.textContent);
}

describe("the time zone on the Profile settings page", () => {
  it("starts from the time zone of the Current User, and says what it changes", async () => {
    expect.hasAssertions();

    const form = await open();

    await expect.element(form.timeZone).toHaveValue("Europe/Paris");
    await expect.element(form.timeZone).toHaveAccessibleDescription(/midnight/u);
  });

  it("sends the chosen time zone, and makes it the Current User's", async () => {
    expect.hasAssertions();

    const form = await open();

    await form.timeZone.fill("new york");
    await page.getByRole("option", { name: "America/New York" }).click();
    await form.save.click();

    await expect.poll(said).toContain("Time zone saved");
    expect(form.api.sent().map(({ method, body }) => ({ body, method }))).toStrictEqual([
      { body: { timeZone: "America/New_York" }, method: "PUT" },
    ]);
    expect(form.queryClient.getQueryData(currentUserQueryOptions.queryKey)).toStrictEqual({
      ...ada,
      timeZone: "America/New_York",
    });
  });

  it("says that the time zone was not saved when the request fails, and keeps the Current User's", async () => {
    expect.hasAssertions();

    const form = await open();
    form.api.overrides.update = () => new Response(null, { status: 500 });

    await form.timeZone.fill("tokyo");
    await page.getByRole("option", { name: "Asia/Tokyo" }).click();
    await form.save.click();

    await expect.poll(said).toContain("Could not save the time zone. Try again.");
    expect(form.queryClient.getQueryData(currentUserQueryOptions.queryKey)).toStrictEqual(ada);
  });
});
