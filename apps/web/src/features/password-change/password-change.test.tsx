import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { renderApp } from "#/testing/render-app.tsx";
import type { ApiHandler } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

const current = "correct horse battery staple";

const chosen = "a brand new password, chosen";

interface SentRequest {
  readonly url: string;
  readonly body: unknown;
}

interface PasswordApi {
  readonly handler: ApiHandler;
  readonly requests: readonly SentRequest[];
}

interface PasswordSettings {
  readonly change: Locator;
  readonly current: Locator;
  readonly next: Locator;
  readonly requests: readonly SentRequest[];
}

function changed(): Response {
  return new Response(null, { status: 204 });
}

/** The API of a Password Change, answering a change with `answer` and keeping what each one sent. */
function passwordApi(answer: () => Response = changed): PasswordApi {
  const requests: SentRequest[] = [];

  async function handler(request: ReadonlyRequest): Promise<Response> {
    requests.push({ body: await request.json(), url: new URL(request.url).pathname });

    return answer();
  }

  return { handler, requests };
}

async function setup(answer?: () => Response): Promise<PasswordSettings> {
  const api = passwordApi(answer);
  await renderApp("/app/settings/password", { api: api.handler });

  return {
    change: page.getByRole("button", { name: "Change the password" }),
    current: page.getByLabelText("Current password"),
    next: page.getByLabelText("New password"),
    requests: api.requests,
  };
}

describe("the PasswordChangeForm", () => {
  it("changes the password as the contract spells it, then says the other devices are signed out", async () => {
    expect.hasAssertions();

    const settings = await setup();

    await settings.current.fill(current);
    await settings.next.fill(chosen);
    await settings.change.click();

    await expect.element(page.getByText("Password changed")).toBeVisible();
    await expect.element(page.getByText("Your other devices are signed out.")).toBeVisible();
    await expect.element(settings.current).toHaveValue("");
    await expect.element(settings.next).toHaveValue("");
    expect(settings.requests).toStrictEqual([
      { body: { currentPassword: current, newPassword: chosen }, url: "/api/me/password" },
    ]);
  });

  it("marks the current password invalid when it is wrong, and focuses it", async () => {
    expect.hasAssertions();

    const settings = await setup(() => Response.json({ _tag: "WrongPassword" }, { status: 400 }));

    await settings.current.fill(current);
    await settings.next.fill(chosen);
    await settings.change.click();

    await expect.element(settings.current).toHaveAttribute("aria-invalid", "true");
    await expect.element(settings.current).toHaveFocus();
    await expect
      .element(settings.current)
      .toHaveAccessibleDescription("To make sure it is you. This is not your current password.");
    await expect.element(settings.next).not.toHaveAttribute("aria-invalid", "true");
  });

  it("says when to try again past the limit", async () => {
    expect.hasAssertions();

    const settings = await setup(() =>
      Response.json({ _tag: "TooManyAttempts", retryAfter: 600 }, { status: 429 }),
    );

    await settings.current.fill(current);
    await settings.next.fill(chosen);
    await settings.change.click();

    await expect
      .element(page.getByText("Too many attempts. Try again in 10 minutes.").first())
      .toBeVisible();
    await expect.element(settings.current).not.toHaveAttribute("aria-invalid", "true");
  });

  it("refuses a new password too short before asking the API", async () => {
    expect.hasAssertions();

    const settings = await setup();

    await settings.current.fill(current);
    await settings.next.fill("short");
    await settings.change.click();

    await expect.element(settings.next).toHaveAttribute("aria-invalid", "true");
    expect(settings.requests).toStrictEqual([]);
  });
});
