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

type EncodedUser = typeof User.Encoded;

const adaProfile = {
  avatarUrl: null,
  country: "GB",
  firstName: "Ada",
  jobTitle: "Analyst",
  lastName: "Lovelace",
  team: "engineering",
} satisfies (typeof User.Encoded)["profile"];

const ada = testUser({ email: "ada@quack.dev", id: "user-ada" });
const adaWithProfile = { ...ada, profile: adaProfile };

interface SentRequest {
  readonly method: string;
  readonly url: Readonly<URL>;
  readonly body: unknown;
}

interface ProfileApi extends Overrides<"update"> {
  readonly handler: ApiHandler;
  readonly sent: () => readonly SentRequest[];
}

interface ProfilePage extends RenderedApp {
  readonly api: ProfileApi;
  readonly avatarUrl: Locator;
  readonly country: Locator;
  readonly firstName: Locator;
  readonly jobTitle: Locator;
  readonly lastName: Locator;
  readonly save: Locator;
  readonly team: Locator;
}

/** The Profile of the Current User, kept in memory: a test replaces how it answers with `override`. */
function profileApi(user: EncodedUser): ProfileApi {
  const requests: SentRequest[] = [];

  const overrides = createOverrides<"update">();

  async function handler(request: ReadonlyRequest): Promise<Response> {
    const url = new URL(request.url);
    requests.push({ body: await request.clone().json(), method: request.method, url });

    const answered = overrides.answerOf("update");

    if (answered !== undefined) return await answered(request);

    const profile: unknown = await request.json();

    return Response.json({ ...user, profile });
  }

  function sent(): readonly SentRequest[] {
    return requests.filter((request) => request.url.pathname === "/api/me/profile");
  }

  return { ...overrides, handler, sent };
}

async function open(user: EncodedUser): Promise<ProfilePage> {
  const api = profileApi(user);
  const app = await renderApp("/app/settings/profile", { api: api.handler, currentUser: user });

  return {
    ...app,
    api,
    avatarUrl: page.getByRole("textbox", { name: "Avatar" }),
    country: page.getByRole("combobox", { name: "Country" }),
    firstName: page.getByRole("textbox", { name: "First name" }),
    jobTitle: page.getByRole("textbox", { name: "Job title" }),
    lastName: page.getByRole("textbox", { name: "Last name" }),
    // The page holds the form of the time zone after this one.
    save: page.getByRole("button", { name: "Save" }).first(),
    team: page.getByRole("combobox", { name: "Team" }),
  };
}

describe("the Profile settings page", () => {
  it("starts from the Profile of the Current User", async () => {
    expect.hasAssertions();

    const form = await open(adaWithProfile);

    await expect.element(form.firstName).toHaveValue("Ada");
    await expect.element(form.lastName).toHaveValue("Lovelace");
    await expect.element(form.jobTitle).toHaveValue("Analyst");
    await expect.poll(() => form.team.element().textContent).toContain("Engineering");
    await expect.element(form.country).toHaveValue("United Kingdom");
    await expect.element(form.avatarUrl).toHaveValue("");
    await expect.element(form.avatarUrl).toBeDisabled();
    await expect.element(form.avatarUrl).toHaveAccessibleDescription(/Not available yet/u);
  });

  it("asks for the name only when there is no Profile yet, and sends nothing", async () => {
    expect.hasAssertions();

    const form = await open(ada);

    await form.save.click();

    await expect.element(form.firstName).toHaveFocus();
    await expect.element(form.firstName).toHaveAccessibleDescription(/Name is required$/u);
    await expect.element(form.lastName).toHaveAccessibleDescription(/Name is required$/u);
    await expect.element(form.team).not.toHaveAttribute("aria-invalid", "true");
    await expect.element(form.country).toBeValid();
    await expect.element(form.jobTitle).toBeValid();
    expect(form.api.sent()).toStrictEqual([]);
  });

  it("sends the Profile trimmed, and makes it the Current User's", async () => {
    expect.hasAssertions();

    const form = await open(ada);

    await form.firstName.fill("  Ada ");
    await form.lastName.fill("Lovelace");
    await form.team.click();
    await page.getByRole("option", { name: "Engineering" }).click();
    await form.country.fill("united k");
    await page.getByRole("option", { name: "United Kingdom" }).click();
    await form.save.click();

    await expect.poll(said).toContain("Profile saved");
    expect(form.api.sent().map(({ method, body }) => ({ body, method }))).toStrictEqual([
      { body: { ...adaProfile, jobTitle: "" }, method: "PUT" },
    ]);
    expect(form.queryClient.getQueryData(currentUserQueryOptions.queryKey)).toStrictEqual({
      ...ada,
      profile: { ...adaProfile, jobTitle: "" },
    });
  });

  it("sends no team and no country once they are emptied", async () => {
    expect.hasAssertions();

    const form = await open(adaWithProfile);

    await form.team.click();
    await page.getByRole("option", { name: "No team" }).click();
    await page.getByRole("button", { name: "Clear" }).click();
    await form.save.click();

    await expect.poll(said).toContain("Profile saved");
    expect(form.api.sent().map(({ body }) => body)).toStrictEqual([
      { ...adaProfile, country: null, team: null },
    ]);
  });

  it("stops saying the Profile is saved at the next edit", async () => {
    expect.hasAssertions();

    const form = await open(adaWithProfile);
    await form.save.click();
    await expect.poll(said).toContain("Profile saved");

    await form.jobTitle.fill("Countess");

    await expect.poll(said).not.toContain("Profile saved");
  });

  it("keeps what was typed when the request fails, and says so", async () => {
    expect.hasAssertions();

    const form = await open(adaWithProfile);
    form.api.override("update", failed);

    await form.firstName.fill("Augusta");
    await form.save.click();

    await expect
      .element(page.getByText("Could not save the profile. Try again.", { exact: true }).first())
      .toBeVisible();
    await expect.element(form.firstName).toHaveValue("Augusta");
  });
});
