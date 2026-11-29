import type { User } from "@quack/contracts/identity/user";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { currentUserQueryOptions } from "#/features/identity/index.ts";
import { createOverrides, failed } from "#/testing/overrides.ts";
import type { Overrides } from "#/testing/overrides.ts";
import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler, RenderedApp } from "#/testing/render-app.tsx";
import { said } from "#/testing/said.ts";

vi.setConfig({ testTimeout: 15_000 });

const ada = testUser({ email: "ada@quack.dev", id: "user-ada", timeZone: "Europe/Paris" });

interface SentRequest {
  readonly method: string;
  readonly url: Readonly<URL>;
  readonly body: unknown;
}

interface TimeZoneApi extends Overrides<"update"> {
  readonly handler: ApiHandler;
  readonly sent: () => readonly SentRequest[];
}

interface TimeZonePage extends RenderedApp {
  readonly api: TimeZoneApi;
  readonly save: Locator;
  readonly timeZone: Locator;
}

/** The time zone of the Current User, kept in memory: a test replaces how it answers with `override`. */
function timeZoneApi(user: typeof User.Encoded): TimeZoneApi {
  const requests: SentRequest[] = [];

  const overrides = createOverrides<"update">();

  async function handler(request: ReadonlyRequest): Promise<Response> {
    requests.push({
      body: await request.clone().json(),
      method: request.method,
      url: new URL(request.url),
    });

    const answered = overrides.answerOf("update");

    if (answered !== undefined) return await answered(request);

    return Response.json({ ...user, ...(await request.json()) });
  }

  function sent(): readonly SentRequest[] {
    return requests.filter((request) => request.url.pathname === "/api/me/time-zone");
  }

  return { ...overrides, handler, sent };
}

async function open(): Promise<TimeZonePage> {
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
    form.api.override("update", failed);

    await form.timeZone.fill("tokyo");
    await page.getByRole("option", { name: "Asia/Tokyo" }).click();
    await form.save.click();

    await expect.poll(said).toContain("Could not save the time zone. Try again.");
    expect(form.queryClient.getQueryData(currentUserQueryOptions.queryKey)).toStrictEqual(ada);
  });
});
