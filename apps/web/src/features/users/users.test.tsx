import { defaultPageSize } from "@quack/contracts/pagination/paginated";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import { said } from "#/testing/said.ts";
import {
  open,
  total,
  twoPages,
  pagination,
  nextPage,
  queryOf,
} from "#/features/users/users-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

function previous(): Locator {
  return pagination().getByRole("link", { name: "Previous" });
}

function currentPages(): (string | null)[] {
  return pagination()
    .getByRole("link")
    .elements()
    .filter((link) => link.checkVisibility())
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.getAttribute("aria-label"));
}

describe("the Users page", () => {
  it("says it is loading while the users are on their way", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const release = api.hold("list");
    await open("/admin/users", api);

    await expect.poll(said).toContain("Loading…");
    release();
  });

  it("lists the email and the Role of each user of the page", async () => {
    expect.hasAssertions();

    await open("/admin/users", twoPages());

    await expect.element(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();
    const first = page.getByRole("row").filter({ hasText: "user-1@quack.dev" });
    await expect.element(first.getByRole("cell", { name: "Admin" })).toBeVisible();
    const other = page.getByRole("row").filter({ hasText: "user-2@quack.dev" });
    await expect.element(other.getByRole("cell", { name: "User" })).toBeVisible();
    expect(page.getByRole("row").elements()).toHaveLength(defaultPageSize + 1);
    await expect.element(page.getByText(/^Page 1 of 2,/u)).toBeVisible();
  });

  it("links to each page by its number, and marks the current one", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    await expect
      .element(pagination().getByRole("link", { name: "Page 1" }))
      .toHaveAttribute("aria-current", "page");

    await pagination().getByRole("link", { name: "Page 2" }).click();

    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({ page: 2 });
    expect(currentPages()).toStrictEqual(["Page 2"]);
  });

  it("counts the users in its footer", async () => {
    expect.hasAssertions();

    await open("/admin/users", twoPages());

    await expect.element(page.getByText(`Page 1 of 2, ${total} users`)).toBeVisible();
  });

  it("counts the users found in its footer once filtered", async () => {
    expect.hasAssertions();

    await open("/admin/users?search=duck", twoPages());

    await expect.element(page.getByText(`Page 1 of 2, ${total} users found`)).toBeVisible();
  });

  it("keeps the rest of the search when it changes page", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users?page=2&search=duck", twoPages());
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();

    await pagination().getByRole("link", { name: "Page 1" }).click();

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({ search: "duck" });
  });

  it("asks the API for the page of the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    await open("/admin/users?page=2", api);

    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    await expect.element(page.getByText(/^Page 2 of 2,/u)).toBeVisible();
    expect(queryOf(api)?.get("page")).toBe("2");
    expect(queryOf(api)?.get("pageSize")).toBe(String(defaultPageSize));
  });

  it("links to the next and the previous page through the URL", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    await expect.element(previous()).toHaveAttribute("aria-disabled", "true");

    await nextPage().click();

    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({ page: 2 });
    await expect.element(nextPage()).toHaveAttribute("aria-disabled", "true");

    await previous().click();

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({});
  });

  it("keeps the page shown while the next one is on its way", async () => {
    expect.hasAssertions();

    const api = twoPages();
    await open("/admin/users", api);
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    const release = api.hold("list");

    await nextPage().click();

    await expect.element(page.getByText(/^Page 2 of 2,/u)).toBeVisible();
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    expect(said()).toStrictEqual([]);
    const body = page.getByRole("table").element().querySelector("tbody");
    expect(body?.getAttribute("aria-busy")).toBe("true");
    release();
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    expect(body?.hasAttribute("aria-busy")).toBe(false);
  });

  it("shows the first page for a page that is not a page number", async () => {
    expect.hasAssertions();

    await open("/admin/users?page=abc", twoPages());

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    await expect.element(page.getByText(/^Page 1 of 2,/u)).toBeVisible();
    expect(currentPages()).toStrictEqual(["Page 1"]);
  });

  it("marks the first page current when the URL names it", async () => {
    expect.hasAssertions();

    await open("/admin/users?page=1", twoPages());

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    expect(currentPages()).toStrictEqual(["Page 1"]);
  });

  it("keeps the focus in the pagination when Next leads to the last page", async () => {
    expect.hasAssertions();

    await open("/admin/users", twoPages());
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();

    nextPage().element().focus();
    await userEvent.keyboard("{Enter}");

    await expect.element(nextPage()).toHaveAttribute("aria-disabled", "true");
    await expect.element(pagination().getByRole("link", { name: "Page 2" })).toHaveFocus();
  });

  it("keeps the focus in the pagination when Previous leads to the first page", async () => {
    expect.hasAssertions();

    await open("/admin/users?page=2", twoPages());
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();

    previous().element().focus();
    await userEvent.keyboard("{Enter}");

    await expect.element(previous()).toHaveAttribute("aria-disabled", "true");
    await expect.element(pagination().getByRole("link", { name: "Page 1" })).toHaveFocus();
  });
});
