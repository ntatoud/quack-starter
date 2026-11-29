import { brand } from "@quack/brand/brand";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler, RenderAppOptions } from "#/testing/render-app.tsx";

const admin = testUser({ role: "admin" });

// Long enough for the table of the Users to be wider than any window.
const ada = testUser({
  id: "user-2",
  email: `ada.${"lovelace".repeat(28)}@example.com`,
  profile: {
    firstName: "Ada",
    lastName: "Lovelace",
    avatarUrl: null,
    jobTitle: "",
    team: null,
    country: null,
  },
});

/** The Todos and the Users of the API: none, and Ada alone. Any other call fails. */
const api: ApiHandler = (request) => {
  const { pathname } = new URL(request.url);

  if (pathname === "/api/todos") return Response.json([]);

  if (pathname === "/api/users") return Response.json({ items: [ada], total: 1 });

  if (pathname === `/api/users/${ada.id}`) return Response.json(ada);

  return new Response(null, { status: 404 });
};

const open = async (url: string, options: Omit<RenderAppOptions, "api"> = {}) =>
  await renderApp(url, { api, ...options });

const sidebar = () => {
  const panel = document.querySelector("[data-slot=sidebar-container]");

  if (!(panel instanceof HTMLElement)) throw new TypeError("No sidebar is drawn.");

  return panel;
};

/** How far the sidebar is from the edge of the window it sits on. */
const edgeOf = (side: "left" | "right") => {
  const { left, right } = sidebar().getBoundingClientRect();

  return { left, right: window.innerWidth - right }[side];
};

// Anew each time: the sidebar moves to the other end of the page, a new element.
const rightClickEmptySpace = async () => {
  const content = sidebar().querySelector("[data-slot=sidebar-content]");

  if (!(content instanceof HTMLElement)) throw new TypeError("The sidebar has no content.");
  const menu = content.querySelector("[data-sidebar=menu]")?.getBoundingClientRect();
  const below = { x: 40, y: (menu?.bottom ?? 0) - content.getBoundingClientRect().top + 40 };

  await page.elementLocator(content).click({ button: "right", position: below });
};

function tableScroller(): HTMLElement {
  const scroller = page.getByRole("table").element().closest("[data-slot=scroll-area-viewport]");

  if (!(scroller instanceof HTMLElement)) throw new TypeError("The table scrolls in no viewport.");

  return scroller;
}

const sidebarSide = () =>
  document.querySelector<HTMLElement>("[data-slot=sidebar][data-side]")?.dataset.side;

describe("the sidebar of the app", () => {
  it("links to the todos and to the administration, for an Admin", async () => {
    await open("/app", { currentUser: admin });

    await expect.element(page.getByRole("link", { name: "Todos" })).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Administration" }))
      .toHaveAttribute("href", "/admin");
  });

  it("does not link to the administration for a User of another Role", async () => {
    await open("/app");

    await expect.element(page.getByRole("link", { name: "Todos" })).toBeVisible();
    expect(page.getByRole("link", { name: "Administration" }).elements()).toStrictEqual([]);
  });

  it("links to the settings from the menu of the Current User", async () => {
    await open("/app");

    await page.getByRole("button", { name: "someone@quack.dev" }).click();

    await expect
      .element(page.getByRole("menuitem", { name: "Settings" }))
      .toHaveAttribute("href", "/app/settings/profile");
  });

  it.each(["left", "right"] as const)("sits on the %s when the device prefers it", async (side) => {
    await open("/app", { preferences: { sidebarSide: side } });

    await expect.poll(() => edgeOf(side)).toBe(0);
  });

  it("moves to the right from a right click on its empty space, and back", async () => {
    const { preferences } = await open("/app");
    await expect.element(page.getByRole("link", { name: "Todos" })).toBeVisible();

    await rightClickEmptySpace();
    await page.getByRole("menuitem", { name: "Move right" }).click();

    await expect.poll(sidebarSide).toBe("right");
    expect(preferences.sidebarSide.get().value).toBe("right");

    await rightClickEmptySpace();
    await page.getByRole("menuitem", { name: "Move left" }).click();

    await expect.poll(sidebarSide).toBe("left");
    expect(preferences.sidebarSide.get().value).toBe("left");
  });

  it("leaves a right click on a link to the browser", async () => {
    await open("/app");

    await page.getByRole("link", { name: "Todos" }).click({ button: "right" });

    expect(page.getByRole("menuitem", { name: /^Move/u }).elements()).toStrictEqual([]);
  });
});

describe("the sidebar of the administration", () => {
  it("links to the users, to the API docs in a new tab, and back to the app", async () => {
    await open("/admin/users", { currentUser: admin });

    await expect
      .element(page.getByRole("link", { name: "Users" }))
      .toHaveAttribute("href", "/admin/users");
    await expect
      .element(page.getByRole("link", { name: "Back to the app" }))
      .toHaveAttribute("href", "/app");
    await expect
      .element(page.getByRole("link", { name: "API docs, opens in a new tab" }))
      .toHaveAttribute("target", "_blank");
    expect(page.getByRole("link", { name: "Todos" }).elements()).toStrictEqual([]);
  });
});

describe("the tab bar of a phone", () => {
  const tabBar = () => page.getByRole("navigation", { name: "Main" });

  it("leads to the pages of the app from the bottom of the screen, with no sidebar to open", async () => {
    await open("/app", { viewport: "phone" });

    await expect.element(tabBar().getByRole("link", { name: "Todos" })).toBeVisible();
    await expect
      .element(tabBar().getByRole("link", { name: "Settings" }))
      .toHaveAttribute("href", "/app/settings");
    expect(page.getByRole("link", { name: "Administration" }).elements()).toStrictEqual([]);
    expect(page.getByRole("button", { name: "Toggle Sidebar" }).elements()).toStrictEqual([]);
    expect(tabBar().element().getBoundingClientRect().bottom).toBe(window.innerHeight);
  });

  it("leads an Admin to the administration from the top bar, out of the tabs", async () => {
    await open("/app", { viewport: "phone", currentUser: admin });

    const administration = page.getByRole("link", { name: "Administration" });
    await expect.element(administration).toHaveAttribute("href", "/admin");
    expect(administration.element().closest("header")).not.toBeNull();
    expect(administration.element().getBoundingClientRect().right).toBeGreaterThan(
      window.innerWidth - 24,
    );
    expect(tabBar().getByRole("link").elements()).toHaveLength(2);
  });

  it("keeps the administration in the sidebar on a wider screen", async () => {
    await open("/app", { currentUser: admin });

    await expect.element(page.getByRole("heading", { name: "Todos" })).toBeVisible();

    const inHeader = page
      .getByRole("link", { name: "Administration" })
      .elements()
      .filter((link) => link.closest("header") !== null);

    expect(inHeader).toStrictEqual([]);
  });

  it.each([
    ["/app", "Todos", "Settings"],
    ["/app/settings/profile", "Settings", "Todos"],
  ])("marks the tab of %s as the current page", async (url, current, other) => {
    await open(url, { viewport: "phone" });

    await expect
      .element(tabBar().getByRole("link", { name: current }))
      .toHaveAttribute("aria-current", "page");
    await expect
      .element(tabBar().getByRole("link", { name: other }))
      .not.toHaveAttribute("aria-current");
  });

  it("gives way to the sidebar on a wider screen", async () => {
    await open("/app");

    await expect.element(page.getByRole("heading", { name: "Todos" })).toBeVisible();
    expect(tabBar().elements()).toStrictEqual([]);
  });

  it("is not in the administration, whose sidebar opens from the top bar", async () => {
    await open("/admin/users", { viewport: "phone", currentUser: admin });

    await expect.element(page.getByRole("heading", { name: "Users" })).toBeVisible();
    expect(tabBar().elements()).toStrictEqual([]);
    await expect.element(page.getByRole("button", { name: "Toggle Sidebar" })).toBeVisible();
  });
});

describe("the top bar of a page", () => {
  it("titles the page without a breadcrumb when no page leads to it", async () => {
    await open("/app");

    await expect.element(page.getByRole("heading", { level: 1, name: "Todos" })).toBeVisible();
    expect(page.getByRole("navigation", { name: "breadcrumb" }).elements()).toStrictEqual([]);
    expect(page.getByRole("button", { name: "Back" }).elements()).toStrictEqual([]);
  });

  it("puts the title of the page after its trail, as a heading that is no link", async () => {
    await open("/app/settings/profile");

    const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
    await expect.element(breadcrumb.getByText("Settings")).toBeVisible();
    expect(breadcrumb.getByRole("link").elements()).toStrictEqual([]);
    const title = breadcrumb.getByRole("heading", { level: 1, name: "Profile" });
    await expect.element(title).toHaveAttribute("aria-current", "page");
    expect(title.getByRole("link").elements()).toStrictEqual([]);
  });

  it("links a page of the trail that has a link", async () => {
    await open(`/admin/users/${ada.id}`, { currentUser: admin });

    await expect
      .element(
        page.getByRole("navigation", { name: "breadcrumb" }).getByRole("link", { name: "Users" }),
      )
      .toHaveAttribute("href", "/admin/users");
  });

  it("goes back to the page before", async () => {
    const { router } = await open("/app");
    await router.navigate({ to: "/app/settings/profile" });

    await page.getByRole("button", { name: "Back" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/app");
  });

  it("goes to the page it names when the app was opened on this one", async () => {
    const { router } = await open(`/admin/users/${ada.id}`, { currentUser: admin });

    await page.getByRole("button", { name: "Back" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/admin/users");
  });

  it("goes to the app when it names no page and the app was opened on this one", async () => {
    const { router } = await open("/app/settings/profile");

    await page.getByRole("button", { name: "Back" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/app");
  });
});

describe("the title of a page", () => {
  it("names the page, then the app", async () => {
    await open("/app");

    await expect.poll(() => document.title).toBe(`Todos | ${brand.pageTitleSuffix}`);
  });

  it("names what the data of the page tells once it is loaded, then the pages that lead to it", async () => {
    await open(`/admin/users/${ada.id}`, { currentUser: admin });

    await expect.poll(() => document.title).toBe(`Ada Lovelace | Users | ${brand.pageTitleSuffix}`);
  });
});

describe("a page wider than the window", () => {
  it.each(["desktop", "phone"] as const)(
    "stays inside it on a %s: the table scrolls, not the window",
    async (viewport) => {
      await open("/admin/users", { viewport, currentUser: admin });
      await expect.element(page.getByRole("table")).toBeVisible();

      expect(document.documentElement.scrollWidth).toBe(window.innerWidth);

      const scroller = tableScroller();

      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
      expect(scroller.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    },
  );

  it.each([
    ["phone", "none"],
    ["desktop", "auto"],
  ] as const)("on a %s, gives the window a scrollbar of width %s", async (viewport, scrollbar) => {
    await open("/app", { viewport });
    await expect.element(page.getByRole("heading", { name: "Todos" })).toBeVisible();

    expect(getComputedStyle(document.documentElement).scrollbarWidth).toBe(scrollbar);
  });
});
