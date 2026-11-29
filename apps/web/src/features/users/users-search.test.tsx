import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  user,
  open,
  total,
  twoPages,
  none,
  sortOf,
  queryOf,
  lastQuery,
} from "#/features/users/users-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

describe("the Users page, search and order", () => {
  it("asks the API once the typing pauses, from the first page, and keeps the search in the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users?page=2", api);
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    const before = api.sent("list").length;
    api.override("list", () => Response.json({ items: [user(7)], total: 1 }));

    await userEvent.type(
      page.getByRole("searchbox", { name: "Search users by name or email" }),
      "User-7",
    );

    await expect.element(page.getByText(/^Page 1 of 1,/u)).toBeVisible();
    expect(api.sent("list")).toHaveLength(before + 1);
    expect(lastQuery(api)?.get("search")).toBe("User-7");
    expect(lastQuery(api)?.get("page")).toBe("1");
    expect({ ...router.state.location.search }).toStrictEqual({ search: "User-7" });
  });

  it("waits for the typing to pause before it asks the API", async () => {
    expect.hasAssertions();

    const api = twoPages();
    await open("/admin/users", api);
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    const before = api.sent("list").length;

    await userEvent.type(page.getByRole("searchbox"), "ad");

    expect(api.sent("list")).toHaveLength(before);
    await expect.poll(() => api.sent("list").length, { timeout: 1000 }).toBe(before + 1);
  });

  it("drops the search from the URL once the field is cleared", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users?search=duck", twoPages());
    await expect.element(page.getByRole("searchbox")).toHaveValue("duck");

    await userEvent.clear(page.getByRole("searchbox"));

    await expect.poll(() => router.state.location.search).toEqual({});
  });

  it("keeps a search typed then cleared in the history, one entry each: Back brings it back", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    const search = page.getByRole("searchbox");

    await userEvent.type(search, "duck");
    await expect.poll(() => router.state.location.search).toEqual({ search: "duck" });
    await userEvent.clear(search);
    await expect.poll(() => [router.state.location.search, router.history.length]).toEqual([{}, 3]);

    router.history.back();
    await expect.poll(() => router.state.location.search).toEqual({ search: "duck" });
    await expect.element(search).toHaveValue("duck");
  });

  it("says no user matches a search that finds none", async () => {
    expect.hasAssertions();

    await open("/admin/users?search=duck", none());

    await expect.element(page.getByRole("table").getByText("No results for “duck”")).toBeVisible();
  });

  it("sorts by a column from its header, from the first page, and keeps the order in the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users?page=2", api);
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    await expect.poll(() => sortOf("Email")).toBe("ascending");

    await page.getByRole("button", { exact: true, name: "Role" }).click();
    await page.getByRole("menuitemradio", { name: "Descending" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ dir: "desc", orderBy: "role" });
    await expect.poll(() => sortOf("Role")).toBe("descending");
    expect(sortOf("Email")).toBeNull();
    expect(lastQuery(api)?.get("orderBy")).toBe("role");
    expect(lastQuery(api)?.get("dir")).toBe("desc");
    expect(lastQuery(api)?.get("page")).toBe("1");
  });

  it("marks the order of its column in the menu of its header", async () => {
    expect.hasAssertions();

    await open("/admin/users?orderBy=role&dir=desc", twoPages());

    await page.getByRole("button", { exact: true, name: "Role" }).click();

    await expect
      .element(page.getByRole("menuitemradio", { name: "Descending" }))
      .toHaveAttribute("aria-checked", "true");
    await expect
      .element(page.getByRole("menuitemradio", { name: "Ascending" }))
      .toHaveAttribute("aria-checked", "false");
  });

  it("leaves the default order out of the URL", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users?orderBy=role&dir=desc&search=user", twoPages());
    await expect.poll(() => sortOf("Role")).toBe("descending");

    await page.getByRole("button", { exact: true, name: "Email" }).click();
    await page.getByRole("menuitemradio", { name: "Ascending" }).click();

    await expect.poll(() => router.state.location.search).toEqual({ search: "user" });
    await expect.poll(() => sortOf("Email")).toBe("ascending");
  });

  it("asks the API for the default order and every Role when the URL names neither", async () => {
    expect.hasAssertions();

    const api = twoPages();
    await open("/admin/users?orderBy=id&dir=up&role=owner", api);

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    expect(queryOf(api)?.get("orderBy")).toBe("email");
    expect(queryOf(api)?.get("dir")).toBe("asc");
    expect(queryOf(api)?.has("role")).toBe(false);
  });
});
