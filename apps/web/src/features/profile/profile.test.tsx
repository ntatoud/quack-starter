import type { User } from "@quack/contracts/identity/user";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { currentUserQueryOptions } from "#/features/identity/index.ts";
import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler } from "#/testing/render-app.tsx";

type EncodedUser = typeof User.Encoded;

const adaProfile = {
  firstName: "Ada",
  lastName: "Lovelace",
  avatarUrl: null,
  jobTitle: "Analyst",
  team: "engineering",
  country: "GB",
} satisfies (typeof User.Encoded)["profile"];

const ada = testUser({ id: "user-ada", email: "ada@quack.dev" });
const adaWithProfile = { ...ada, profile: adaProfile };

/** The Profile of the Current User, kept in memory: a test replaces how it answers in `overrides`. */
const profileApi = (user: EncodedUser) => {
  const requests: { readonly method: string; readonly url: URL; readonly body: unknown }[] = [];

  const overrides: Partial<Record<"update", ApiHandler>> = {};

  const handler: ApiHandler = async (request) => {
    const url = new URL(request.url);
    requests.push({ method: request.method, url, body: await request.clone().json() });

    if (overrides.update !== undefined) return await overrides.update(request);

    const profile: unknown = await request.json();

    return Response.json({ ...user, profile });
  };

  const sent = () => requests.filter((request) => request.url.pathname === "/api/me/profile");

  return { handler, overrides, sent };
};

const open = async (user: EncodedUser) => {
  const api = profileApi(user);
  const app = await renderApp("/app/settings/profile", { api: api.handler, currentUser: user });

  return {
    ...app,
    api,
    firstName: page.getByRole("textbox", { name: "First name" }),
    lastName: page.getByRole("textbox", { name: "Last name" }),
    jobTitle: page.getByRole("textbox", { name: "Job title" }),
    team: page.getByRole("combobox", { name: "Team" }),
    country: page.getByRole("combobox", { name: "Country" }),
    avatarUrl: page.getByRole("textbox", { name: "Avatar" }),
    // The page holds the form of the time zone after this one.
    save: page.getByRole("button", { name: "Save" }).first(),
  };
};

const said = () =>
  page
    .getByRole("status")
    .elements()
    .map((status) => status.textContent);

describe("the Profile settings page", () => {
  it("starts from the Profile of the Current User", async () => {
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
    const form = await open(ada);

    await form.firstName.fill("  Ada ");
    await form.lastName.fill("Lovelace");
    await form.team.click();
    await page.getByRole("option", { name: "Engineering" }).click();
    await form.country.fill("united k");
    await page.getByRole("option", { name: "United Kingdom" }).click();
    await form.save.click();

    await expect.poll(said).toContain("Profile saved");
    expect(form.api.sent().map(({ method, body }) => ({ method, body }))).toStrictEqual([
      { method: "PUT", body: { ...adaProfile, jobTitle: "" } },
    ]);
    expect(form.queryClient.getQueryData(currentUserQueryOptions.queryKey)).toStrictEqual({
      ...ada,
      profile: { ...adaProfile, jobTitle: "" },
    });
  });

  it("sends no team and no country once they are emptied", async () => {
    const form = await open(adaWithProfile);

    await form.team.click();
    await page.getByRole("option", { name: "No team" }).click();
    await page.getByRole("button", { name: "Clear" }).click();
    await form.save.click();

    await expect.poll(said).toContain("Profile saved");
    expect(form.api.sent().map(({ body }) => body)).toStrictEqual([
      { ...adaProfile, team: null, country: null },
    ]);
  });

  it("stops saying the Profile is saved at the next edit", async () => {
    const form = await open(adaWithProfile);
    await form.save.click();
    await expect.poll(said).toContain("Profile saved");

    await form.jobTitle.fill("Countess");

    await expect.poll(said).not.toContain("Profile saved");
  });

  it("keeps what was typed when the request fails, and says so", async () => {
    const form = await open(adaWithProfile);
    form.api.overrides.update = () => new Response(null, { status: 500 });

    await form.firstName.fill("Augusta");
    await form.save.click();

    await expect
      .element(page.getByText("Could not save the profile. Try again.", { exact: true }).first())
      .toBeVisible();
    await expect.element(form.firstName).toHaveValue("Augusta");
  });
});
