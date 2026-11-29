import { elementOf } from "@quack/ui/testing/dom";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import {
  user,
  ada,
  usersApi,
  open,
  total,
  twoPages,
  none,
  sortOf,
  queryOf,
  lastQuery,
} from "#/features/users/users-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

function columnPicker(): Locator {
  return page.getByRole("button", { name: "Columns" });
}

function headerOf(title: string): Locator {
  return page.getByRole("table").getByText(title, { exact: true });
}

describe("the Users page, filters", () => {
  it("adds a filter on the Role from its header, and keeps the Role chosen in the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users?page=2", api);
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    api.override("list", () => Response.json({ items: [user(1, "admin")], total: 1 }));

    await page.getByRole("button", { exact: true, name: "Role" }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    await page.getByRole("menuitemradio", { name: "Admin" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ role: "admin" });
    await expect.element(page.getByRole("button", { name: "Role: Admin" })).toBeVisible();
    await expect.element(page.getByText(/^Page 1 of 1,/u)).toBeVisible();
    expect(lastQuery(api)?.get("role")).toBe("admin");
    expect(lastQuery(api)?.get("page")).toBe("1");
  });

  it("keeps the Role filter it adds until it is removed, even without a Role", async () => {
    expect.hasAssertions();

    await open("/admin/users", twoPages());
    await page.getByRole("button", { exact: true, name: "Role" }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    await expect.element(page.getByRole("menuitemradio", { name: "Admin" })).toBeVisible();

    await userEvent.keyboard("{Escape}");

    await expect.element(page.getByRole("button", { name: "Role: Select" })).toHaveFocus();
  });

  it("removes the Role filter, and hands the focus to the search", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users?role=admin&search=user", twoPages());

    await page.getByRole("button", { name: "Remove the Role filter" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ search: "user" });
    expect(page.getByRole("button", { name: "Role: Admin" }).elements()).toHaveLength(0);
    await expect.element(page.getByRole("searchbox")).toHaveFocus();
  });

  it.each(["Email", "Name"])("filters by %s from its header in the search", async (column) => {
    expect.hasAssertions();

    await open("/admin/users", twoPages());

    await page.getByRole("button", { exact: true, name: column }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();

    await expect
      .element(page.getByRole("searchbox", { name: "Search users by name or email" }))
      .toHaveFocus();
  });

  it("says no user has the Role of a filter that finds none", async () => {
    expect.hasAssertions();

    await open("/admin/users?role=admin", none());

    await expect
      .element(page.getByRole("table").getByText("No results", { exact: true }))
      .toBeVisible();
  });

  it("hides a Role filter that loses its value when going back", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    await page.getByRole("button", { exact: true, name: "Role" }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    await page.getByRole("menuitemradio", { name: "Admin" }).click();
    await expect.element(page.getByRole("button", { name: "Role: Admin" })).toBeVisible();

    router.history.back();

    await expect.poll(() => router.state.location.search).toEqual({});
    await expect
      .poll(() => page.getByRole("group", { name: "Role filter" }).elements())
      .toHaveLength(0);
  });

  it("selects the search from the Email column, so typing replaces it", async () => {
    expect.hasAssertions();

    await open("/admin/users?search=duck", twoPages());

    await page.getByRole("button", { exact: true, name: "Email" }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();

    const searchbox = page.getByRole("searchbox");
    await expect.element(searchbox).toHaveFocus();
    const input = elementOf(HTMLInputElement, searchbox.element());
    expect([input.selectionStart, input.selectionEnd]).toStrictEqual([0, "duck".length]);
  });

  it("adds a filter from the button next to the search", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users", api);

    await page.getByRole("button", { name: "Add filter" }).click();
    await page.getByRole("menuitem", { name: "Role" }).click();
    await page.getByRole("menuitemradio", { name: "Admin" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ role: "admin" });
    await expect.element(page.getByRole("button", { name: "Role: Admin" })).toBeVisible();
    expect(lastQuery(api)?.get("role")).toBe("admin");
  });

  it("hides the button once every filter is shown", async () => {
    expect.hasAssertions();

    await open("/admin/users?status=active&role=user&team=design&onboarded=true", twoPages());

    await expect.element(page.getByRole("button", { name: "Onboarded: Yes" })).toBeVisible();
    expect(page.getByRole("button", { name: "Add filter" }).elements()).toHaveLength(0);
  });

  it("shows the Profile, the Status, and the dates of a User, and Never for one who never signed in", async () => {
    expect.hasAssertions();

    await open("/admin/users", usersApi(ada, user(2)));

    const row = page.getByRole("row").filter({ hasText: "ada@quack.dev" });
    await expect.element(row.getByText("Ada Lovelace", { exact: true })).toBeVisible();
    await expect.element(row.getByRole("cell", { name: "Suspended" })).toBeVisible();
    await expect.element(row.getByRole("cell", { name: "Engineering" })).toBeVisible();
    await expect.element(row.getByRole("cell", { name: "Analyst" })).toBeVisible();
    await expect.element(row.getByRole("cell", { name: "United Kingdom" })).toBeVisible();
    await expect.element(row.getByRole("cell", { name: "Never" })).toBeVisible();
    await expect.element(row.getByRole("cell", { name: "Jan 1, 2026" })).toBeVisible();
    await expect.element(row.getByRole("cell", { name: "Jan 2, 2026" })).toBeVisible();
    const other = page.getByRole("row").filter({ hasText: "user-2@quack.dev" });
    await expect.element(other.getByText("No profile")).toBeVisible();
    await expect.element(other.getByRole("cell", { name: "Not yet" })).toBeVisible();
  });

  it.each([
    { orderBy: "lastSignInAt", title: "Last sign-in" },
    { orderBy: "onboardedAt", title: "Onboarded" },
    { orderBy: "createdAt", title: "Created" },
  ])("sorts by the date $title from its header", async ({ title, orderBy }) => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users", api);
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();

    await page.getByRole("button", { exact: true, name: title }).click();
    await page.getByRole("menuitemradio", { name: "Descending" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ dir: "desc", orderBy });
    await expect.poll(() => sortOf(title)).toBe("descending");
    expect(lastQuery(api)?.get("orderBy")).toBe(orderBy);
  });

  it("offers no filter from the header of a column that has none", async () => {
    expect.hasAssertions();

    await open("/admin/users", twoPages());

    await page.getByRole("button", { exact: true, name: "Country" }).click();

    await expect.element(page.getByRole("menuitemradio", { name: "Ascending" })).toBeVisible();
    expect(page.getByRole("menuitem", { name: "Filter" }).elements()).toHaveLength(0);
  });

  it("filters by the status and the team from their header, and keeps both in the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users", api);
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();

    await page.getByRole("button", { exact: true, name: "Status" }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    await page.getByRole("menuitemradio", { name: "Suspended" }).click();
    await page.getByRole("button", { exact: true, name: "Team" }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    await page.getByRole("menuitemradio", { name: "Design" }).click();

    await expect
      .poll(() => router.state.location.search)
      .toEqual({ status: "suspended", team: "design" });
    await expect.element(page.getByRole("button", { name: "Status: Suspended" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Team: Design" })).toBeVisible();
    expect(lastQuery(api)?.get("status")).toBe("suspended");
    expect(lastQuery(api)?.get("team")).toBe("design");
  });

  it("filters the Users not yet onboarded from the header, and keeps it in the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users", api);
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();

    await page.getByRole("button", { exact: true, name: "Onboarded" }).click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    await page.getByRole("menuitemradio", { name: "No" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ onboarded: false });
    await expect.element(page.getByRole("button", { name: "Onboarded: No" })).toBeVisible();
    expect(lastQuery(api)?.get("onboarded")).toBe("false");
  });

  it("says no user matches the filters when none does", async () => {
    expect.hasAssertions();

    await open("/admin/users?status=invited&team=sales", none());

    await expect
      .element(page.getByRole("table").getByText("No results", { exact: true }))
      .toBeVisible();
  });

  it("asks the API for every status and team when the URL names neither", async () => {
    expect.hasAssertions();

    const api = twoPages();
    await open("/admin/users?status=deleted&team=Sales", api);

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    expect(queryOf(api)?.has("status")).toBe(false);
    expect(queryOf(api)?.has("team")).toBe(false);
  });

  it("hides a column from the column picker, and keeps the columns hidden in the URL", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    await expect.element(headerOf("Country")).toBeVisible();

    await columnPicker().click();
    await page.getByRole("menuitemcheckbox", { name: "Country" }).click();

    expect(headerOf("Country").elements()).toHaveLength(0);
    await expect.poll(() => router.state.location.search).toEqual({ hidden: ["country"] });
  });

  it("asks the API for the page size chosen, from the first page", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users?page=2", api);
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();

    await page.getByRole("combobox", { name: "Rows per page" }).click();
    await page.getByRole("option", { name: "50" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ size: 50 });
    expect(lastQuery(api)?.get("pageSize")).toBe("50");
    expect(lastQuery(api)?.get("page")).toBe("1");
  });
});
