import { defaultPageSize } from "@quack/contracts/pagination/paginated";
import { elementOf } from "@quack/ui/testing/dom";
import { Effect, Schema } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { failed } from "#/testing/overrides.ts";
import {
  user,
  ada,
  usersApi,
  open,
  total,
  twoPages,
  pagination,
  nextPage,
} from "#/features/users/users-fixtures.tsx";
import type { UsersApi } from "#/features/users/users-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

const Listed = Schema.Struct({ items: Schema.Unknown });

const decodeItems = Schema.decodeEffect(Schema.fromJsonString(Listed));

/** Nine full pages of Users, the same page whichever is asked. */
function ninePages(): UsersApi {
  const api = twoPages();
  api.override("list", async (request) => {
    const response = await api.answer.list(request);
    const listed = await response.text();
    const { items } = await Effect.runPromise(decodeItems(listed));

    return Response.json({ items, total: defaultPageSize * 9 });
  });

  return api;
}

function footerOfTable(): HTMLElement {
  return elementOf(HTMLElement, pagination().element().closest("[data-slot=data-table-footer]"));
}

function scrollerOfTable(): HTMLElement {
  return elementOf(
    HTMLElement,
    page.getByRole("table").element().closest("[data-slot=scroll-area-viewport]"),
  );
}

describe("the Users page, rows and history", () => {
  it("opens the page of a User clicked anywhere in their row", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    const row = page.getByRole("row").filter({ hasText: "user-2@quack.dev" });

    // A cell, not its text: the link of the row covers the text, and takes the click.
    await row.getByRole("cell").nth(1).click();

    await expect
      .element(page.getByRole("heading", { level: 1, name: "user-2@quack.dev" }))
      .toBeVisible();
    expect(router.state.location.pathname).toBe("/admin/users/user-2");
  });

  it("makes each row a link to its User, named by the User", async () => {
    expect.hasAssertions();

    await open("/admin/users", usersApi(ada, user(2)));

    await expect
      .element(page.getByRole("link", { name: "Ada Lovelace" }))
      .toHaveAttribute("href", "/admin/users/user-ada");
    await expect
      .element(page.getByRole("link", { name: "user-2@quack.dev" }))
      .toHaveAttribute("href", "/admin/users/user-2");
    expect(page.getByRole("table").getByRole("link").elements()).toHaveLength(2);
  });

  it("scrolls its rows under the header, and keeps the footer in the window", async () => {
    expect.hasAssertions();

    await open("/admin/users", twoPages());
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();

    const scroller = scrollerOfTable();
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    scroller.scrollTop = scroller.scrollHeight;

    const bounds = scroller.getBoundingClientRect();
    const header = page.getByText("Email", { exact: true }).element().getBoundingClientRect();
    expect(header.top).toBeGreaterThanOrEqual(bounds.top);
    const footer = pagination().element().getBoundingClientRect();
    expect(footer.top).toBeGreaterThanOrEqual(bounds.bottom);
    expect(footer.bottom).toBeLessThanOrEqual(window.innerHeight);
  });

  it("stacks the footer when the table is narrow, beside the sidebar of a wide window", async () => {
    expect.hasAssertions();

    await open("/admin/users?page=5", ninePages());
    await page.viewport(800, 800);
    await expect.element(nextPage()).toBeVisible();

    const footer = footerOfTable();
    expect(footer.scrollWidth).toBe(footer.clientWidth);

    const summaryBox = page
      .getByText(/^Page 5 of 9,/u)
      .element()
      .getBoundingClientRect();

    expect(summaryBox.bottom).toBeLessThanOrEqual(
      pagination().element().getBoundingClientRect().top,
    );
  });

  it("puts the footer on one row when the table is wide", async () => {
    expect.hasAssertions();

    await open("/admin/users?page=5", ninePages());
    await expect.element(nextPage()).toBeVisible();

    const summaryBox = page
      .getByText(/^Page 5 of 9,/u)
      .element()
      .getBoundingClientRect();

    const links = pagination().element().getBoundingClientRect();
    expect(summaryBox.top).toBeGreaterThanOrEqual(links.top);
    expect(summaryBox.bottom).toBeLessThanOrEqual(links.bottom);
  });

  it("fits the pagination in the width of a phone", async () => {
    expect.hasAssertions();

    await open("/admin/users?page=5", ninePages(), { viewport: "phone" });

    await expect.element(nextPage()).toBeVisible();
    const footer = footerOfTable();
    expect(footer.scrollWidth).toBe(footer.clientWidth);
    expect(nextPage().element().getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth,
    );
  });

  it("goes to the last page from a page past it, in place in the history", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users?page=9", twoPages());

    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({ page: 2 });
    expect(router.history).toHaveLength(1);
  });

  it("brings each page back on Back and Forward", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    await expect
      .element(pagination().getByRole("link", { name: "Page 2" }))
      .toHaveAttribute("href", "/admin/users?page=2");
    await expect
      .element(pagination().getByRole("link", { name: "Page 1" }))
      .toHaveAttribute("href", "/admin/users");

    await nextPage().click();
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();

    router.history.back();
    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({});
    router.history.forward();
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({ page: 2 });
  });

  it("leaves a click with a modifier on a page to the browser", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users", twoPages());
    const link = pagination().getByRole("link", { name: "Page 2" });
    await expect.element(link).toBeVisible();
    const prevented: boolean[] = [];
    // After the app's handler, and before the browser opens a tab.
    document.addEventListener(
      "click",
      (event) => {
        prevented.push(event.defaultPrevented);
        event.preventDefault();
      },
      { once: true },
    );

    link
      .element()
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));

    expect(prevented).toStrictEqual([false]);
    expect({ ...router.state.location.search }).toStrictEqual({});
  });

  it("drops a blank search from the URL in place, without a history entry", async () => {
    expect.hasAssertions();

    const { router } = await open("/admin/users?search=%20&page=2", twoPages());

    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    await expect.element(page.getByRole("searchbox")).toHaveValue("");
    expect(router.history).toHaveLength(1);
    expect(router.history.location.search).toBe("?page=2");
  });

  it("keeps the pinned columns of the URL from page to page", async () => {
    expect.hasAssertions();

    const pinned = encodeURIComponent(JSON.stringify(["email"]));
    const { router } = await open(`/admin/users?pinned=${pinned}`, twoPages());

    await nextPage().click();

    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    expect({ ...router.state.location.search }).toStrictEqual({ page: 2, pinned: ["email"] });
    router.history.back();
    await expect.poll(() => router.state.location.search).toEqual({ pinned: ["email"] });
  });

  it("offers to try again when the users cannot be loaded, and loads them on the retry", async () => {
    expect.hasAssertions();

    const api = twoPages();
    api.override("list", failed);
    await open("/admin/users", api);

    await expect
      .element(page.getByRole("alert").getByText("Could not load the users"))
      .toBeVisible();

    api.restore("list");
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
  });
});
