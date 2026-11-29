import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import { failed } from "#/testing/overrides.ts";
import type { RenderedApp } from "#/testing/render-app.tsx";
import { said } from "#/testing/said.ts";
import {
  admin,
  user,
  ada,
  idOf,
  notFound,
  usersApi,
  open,
} from "#/features/users/users-fixtures.tsx";
import type { UsersApi } from "#/features/users/users-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

async function openUser(api: UsersApi, id = ada.id): Promise<RenderedApp> {
  return await open(`/admin/users/${id}`, api);
}

async function confirmSuspension(): Promise<void> {
  await page.getByRole("button", { name: "Suspend" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Suspend user" }).click();
}

/** The heading of the User in the page, not the title of its top bar. */
function userHeading(name: string): Locator {
  return page.getByRole("heading", { level: 2, name });
}

function summary(): Locator {
  return page.getByRole("region", { name: "Summary" });
}

function detailOf(term: string): string | undefined {
  return page.getByRole("term").filter({ hasText: term }).element().nextElementSibling?.textContent;
}

function terms(): string[] {
  return page
    .getByRole("term")
    .elements()
    .map((term) => term.textContent);
}

const changeFailed = "Could not change the user. Try again.";

describe("the page of a User", () => {
  it("asks the API for the User of the id, and names the page after them", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    await openUser(api);

    await expect.element(userHeading("Ada Lovelace")).toBeVisible();
    await expect
      .element(page.getByRole("heading", { level: 1, name: "Ada Lovelace" }))
      .toBeVisible();
    expect(api.sent("get").map(({ url }) => url.pathname)).toStrictEqual(["/api/users/user-ada"]);
    await expect.poll(() => document.title).toMatch(/^Ada Lovelace/u);
  });

  it("says it is loading while the User is on its way", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    const release = api.hold("get");
    await openUser(api);

    await expect.poll(said).toContain("Loading the user…");
    release();
  });

  it("shows who the User is once, then their Profile and their activity", async () => {
    expect.hasAssertions();

    await openUser(usersApi(ada));

    await expect.element(userHeading("Ada Lovelace")).toBeVisible();
    expect(page.getByText("ada@quack.dev").elements()).toHaveLength(1);
    expect(summary().getByText("Suspended", { exact: true }).elements()).toHaveLength(1);
    expect(summary().getByText("Admin", { exact: true }).elements()).toHaveLength(1);
    expect(terms().map((term) => [term, detailOf(term)])).toStrictEqual([
      ["Team", "Engineering"],
      ["Job title", "Analyst"],
      ["Country", expect.stringContaining("United Kingdom")],
      ["Created", "Jan 1, 2026"],
      ["Onboarded", "Jan 2, 2026"],
      ["Last sign-in", "Never"],
    ]);
  });

  it("says a User who has not onboarded has no Profile yet", async () => {
    expect.hasAssertions();

    await openUser(usersApi({ ...ada, onboardedAt: null, profile: null }));

    await expect.element(page.getByText(/No profile yet/u)).toBeVisible();
    expect(detailOf("Onboarded")).toBe("Not yet");
    await expect.element(userHeading("ada@quack.dev")).toBeVisible();
    expect(page.getByRole("term").filter({ hasText: "Team" }).elements()).toHaveLength(0);
  });

  it("says no User has an id the API does not know, and links to the list", async () => {
    expect.hasAssertions();

    await openUser(usersApi(), "nobody");

    await expect.element(page.getByRole("alert").getByText("No such user")).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "See every user" }))
      .toHaveAttribute("href", "/admin/users");
  });

  it("offers to try again when the User cannot be loaded, and loads them on the retry", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    api.override("get", failed);
    await openUser(api);
    await expect
      .element(page.getByRole("alert").getByText("Could not load the user"))
      .toBeVisible();

    api.restore("get");
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.element(userHeading("Ada Lovelace")).toBeVisible();
  });

  it("suspends an active User once confirmed, and shows them suspended", async () => {
    expect.hasAssertions();

    const api = usersApi({ ...ada, status: "active" });
    await openUser(api);

    await page.getByRole("button", { name: "Suspend" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Suspend Ada Lovelace?" });
    await expect.element(dialog).toBeVisible();
    expect(api.sent("update")).toHaveLength(0);
    await dialog.getByRole("button", { name: "Suspend user" }).click();

    await expect.element(page.getByRole("button", { name: "Reactivate" })).toBeVisible();
    expect(page.getByRole("alertdialog").elements()).toHaveLength(0);
    expect(api.sent("update").map(({ body }) => body)).toStrictEqual([{ status: "suspended" }]);
    expect(summary().getByText("Suspended", { exact: true }).elements()).toHaveLength(1);
  });

  it("makes an admin a user at once", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    await openUser(api);

    await page.getByRole("button", { name: "Remove admin" }).click();

    await expect.element(page.getByRole("button", { name: "Make admin" })).toBeVisible();
    expect(api.sent("update").map(({ body }) => body)).toStrictEqual([{ role: "user" }]);
  });

  it("makes a user an admin once confirmed", async () => {
    expect.hasAssertions();

    const api = usersApi({ ...ada, role: "user" });
    await openUser(api);

    await page.getByRole("button", { name: "Make admin" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Make Ada Lovelace an admin?" });
    await dialog.getByRole("button", { name: "Make admin" }).click();

    await expect.element(page.getByRole("button", { name: "Remove admin" })).toBeVisible();
    expect(api.sent("update").map(({ body }) => body)).toStrictEqual([{ role: "admin" }]);
  });

  it("offers neither to suspend nor to reactivate an invited User", async () => {
    expect.hasAssertions();

    await openUser(usersApi({ ...ada, status: "invited" }));

    await expect.element(page.getByRole("button", { name: "Remove admin" })).toBeVisible();
    expect(page.getByRole("button", { name: /Suspend|Reactivate/u }).elements()).toHaveLength(0);
  });

  it("offers no change to the Admin looking at their own page", async () => {
    expect.hasAssertions();

    await openUser(usersApi(admin), admin.id);

    await expect.element(userHeading(admin.email)).toBeVisible();
    expect(summary().getByRole("button").elements()).toHaveLength(0);
  });

  it("offers no other change while one runs", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    await openUser(api);
    const release = api.hold("update");

    await page.getByRole("button", { name: "Reactivate" }).click();

    await expect.element(page.getByRole("button", { name: "Delete" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Remove admin" })).toBeDisabled();
    release();
    await expect.element(page.getByRole("button", { name: "Suspend" })).toBeEnabled();
    await expect.element(page.getByRole("button", { name: "Delete" })).toBeEnabled();
  });

  it("says so beside the buttons when a change fails", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    api.override("update", failed);
    await openUser(api);

    await page.getByRole("button", { name: "Reactivate" }).click();

    await expect.element(page.getByRole("alert").getByText(changeFailed)).toBeVisible();
  });

  it("stops saying a change failed once another one starts", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    api.override("update", failed);
    await openUser(api);
    await page.getByRole("button", { name: "Remove admin" }).click();
    await expect.element(page.getByText(changeFailed)).toBeVisible();

    api.restore("update");
    await page.getByRole("button", { name: "Reactivate" }).click();

    await expect.poll(() => page.getByText(changeFailed).elements()).toHaveLength(0);
  });

  it("suspends nobody when the confirmation is cancelled", async () => {
    expect.hasAssertions();

    const api = usersApi({ ...ada, status: "active" });
    await openUser(api);

    await page.getByRole("button", { name: "Suspend" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();

    await expect.element(page.getByRole("button", { name: "Suspend" })).toHaveFocus();
    expect(api.sent("update")).toHaveLength(0);
  });

  it("keeps the confirmation open while its request runs, and lets nothing else be pressed", async () => {
    expect.hasAssertions();

    const api = usersApi({ ...ada, status: "active" });
    await openUser(api);
    const release = api.hold("update");

    await confirmSuspension();

    const dialog = page.getByRole("alertdialog");

    await expect.element(dialog.getByRole("button", { name: "Suspend user" })).toBeDisabled();
    await expect.element(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    release();
    await expect.poll(() => page.getByRole("alertdialog").elements()).toHaveLength(0);
  });

  it("keeps the confirmation open and says so when the suspension fails, then forgets it once closed", async () => {
    expect.hasAssertions();

    const api = usersApi({ ...ada, status: "active" });
    api.override("update", failed);
    await openUser(api);

    await page.getByRole("button", { name: "Suspend" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Suspend user" }).click();
    await expect.element(dialog.getByRole("alert").getByText(changeFailed)).toBeVisible();

    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Suspend" }).click();

    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    expect(page.getByText(changeFailed).elements()).toHaveLength(0);
  });

  it("succeeds when the confirmation is tried again after a failure", async () => {
    expect.hasAssertions();

    const api = usersApi({ ...ada, status: "active" });
    api.override("update", failed);
    await openUser(api);
    await page.getByRole("button", { name: "Suspend" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Suspend user" }).click();
    await expect.element(dialog.getByRole("alert").getByText(changeFailed)).toBeVisible();

    api.restore("update");
    await dialog.getByRole("button", { name: "Suspend user" }).click();

    await expect.element(page.getByRole("button", { name: "Reactivate" })).toBeVisible();
    expect(page.getByRole("alertdialog").elements()).toHaveLength(0);
  });

  it("deletes a User once confirmed, and leads back to the Users table, without them", async () => {
    expect.hasAssertions();

    const api = usersApi(ada, user(2));
    const { router } = await openUser(api);

    await page.getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Delete Ada Lovelace?" });
    await expect.element(dialog.getByText(/cannot be undone/u)).toBeVisible();
    expect(api.sent("remove")).toHaveLength(0);
    await dialog.getByRole("button", { name: "Delete user" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/admin/users");
    await expect.element(page.getByText("user-2@quack.dev")).toBeVisible();
    expect(page.getByText("ada@quack.dev").elements()).toHaveLength(0);
    expect(api.sent("remove").map(({ url }) => url.pathname)).toStrictEqual([
      "/api/users/user-ada",
    ]);
  });

  it("keeps the User page and says so when the deletion fails", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    api.override("remove", failed);
    await openUser(api);

    await page.getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Delete Ada Lovelace?" });
    await dialog.getByRole("button", { name: "Delete user" }).click();

    await expect
      .element(dialog.getByRole("alert").getByText("Could not delete the user. Try again."))
      .toBeVisible();
    // Behind the dialog, so out of the accessibility tree: found by its text.
    expect(page.getByText("ada@quack.dev", { exact: true }).elements()).not.toHaveLength(0);
  });

  it("leads to the Users table when another Admin deleted the User first", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    api.override("remove", (request) => notFound(idOf(request)));
    const { router } = await openUser(api);

    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete user" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/admin/users");
  });
});
