import { User } from "@quack/contracts/identity/user";
import type { Role } from "@quack/contracts/identity/user";
import { defaultPageSize } from "@quack/contracts/pagination/paginated";
import { elementOf } from "@quack/ui/testing/dom";
import { Effect, Schema } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler, RenderAppOptions } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

type EncodedUser = typeof User.Encoded;

const admin = testUser({ email: "admin@quack.dev", id: "user-admin", role: "admin" });

function user(ordinal: number, role: Role = "user") {
  return testUser({
    email: `user-${ordinal}@quack.dev`,
    id: `user-${ordinal}`,
    onboardedAt: null,
    role,
  });
}

const ada = testUser({
  email: "ada@quack.dev",
  id: "user-ada",
  onboardedAt: "2026-01-02T00:00:00.000Z",
  profile: {
    avatarUrl: null,
    country: "GB",
    firstName: "Ada",
    jobTitle: "Analyst",
    lastName: "Lovelace",
    team: "engineering",
  },
  role: "admin",
  status: "suspended",
});

type Endpoint = "list" | "get" | "update" | "remove";

function endpointOf(request: Request): Endpoint {
  if (request.method === "PATCH") return "update";

  if (request.method === "DELETE") return "remove";

  return new URL(request.url).pathname === "/api/users" ? "list" : "get";
}

function idOf(request: Request) {
  return new URL(request.url).pathname.split("/").at(-1) ?? "";
}

function notFound(id: string) {
  return Response.json({ _tag: "UserNotFound", id }, { status: 404 });
}

function failed(): Response {
  return new Response(null, { status: 500 });
}

const Changes = Schema.Struct({
  role: Schema.optionalKey(User.fields.role),
  status: Schema.optionalKey(User.fields.status),
});

const decodeChanges = Schema.decodeEffect(Schema.fromJsonString(Changes));

const Listed = Schema.Struct({ items: Schema.Unknown });

const decodeItems = Schema.decodeEffect(Schema.fromJsonString(Listed));

/**
 * The Users of the API, kept in memory: the list pages them in their order, and ignores its search, filters and
 * order. A test replaces how one endpoint answers in `overrides`, at any time, and reaches the usual answer through
 * `answer`.
 */
function usersApi(...initial: readonly EncodedUser[]) {
  let users = [...initial];
  const requests: { readonly endpoint: Endpoint; readonly url: URL; body: unknown }[] = [];
  const overrides: Partial<Record<Endpoint, ApiHandler>> = {};

  const answer: Record<Endpoint, ApiHandler> = {
    get: (request) => {
      const found = users.find((one) => one.id === idOf(request));

      return found === undefined ? notFound(idOf(request)) : Response.json(found);
    },
    list: (request) => {
      const { searchParams } = new URL(request.url);
      const size = Number(searchParams.get("pageSize"));
      const start = (Number(searchParams.get("page")) - 1) * size;

      return Response.json({ items: users.slice(start, start + size), total: users.length });
    },
    remove: (request) => {
      const id = idOf(request);

      if (!users.some((one) => one.id === id)) return notFound(id);

      users = users.filter((one) => one.id !== id);

      return new Response(null, { status: 204 });
    },
    update: async (request) => {
      const id = idOf(request);
      const body = await request.text();
      const changes = await Effect.runPromise(decodeChanges(body));
      users = users.map((one) => (one.id === id ? { ...one, ...changes } : one));
      const found = users.find((one) => one.id === id);

      return found === undefined ? notFound(id) : Response.json(found);
    },
  };

  async function handler(request: Request): Promise<Response> {
    const endpoint = endpointOf(request);
    const body: unknown = endpoint === "update" ? await request.clone().json() : undefined;
    requests.push({ body, endpoint, url: new URL(request.url) });

    return await (overrides[endpoint] ?? answer[endpoint])(request);
  }

  /** Holds every request to `endpoint` until the returned function lets them through, answered as usual. */
  function hold(endpoint: Endpoint) {
    const release: PromiseWithResolvers<void> = Promise.withResolvers();
    overrides[endpoint] = async (request) => {
      await release.promise;

      return await answer[endpoint](request);
    };

    return () => {
      release.resolve();
    };
  }

  function sent(endpoint: Endpoint) {
    return requests.filter((request) => request.endpoint === endpoint);
  }

  return { answer, handler, hold, overrides, sent };
}

type UsersApi = ReturnType<typeof usersApi>;

async function open(url: string, api: UsersApi, options: Omit<RenderAppOptions, "api"> = {}) {
  return await renderApp(url, { api: api.handler, currentUser: admin, ...options });
}

const total = defaultPageSize + 1;

/** Two pages of Users, an Admin first. */
function twoPages() {
  return usersApi(
    user(1, "admin"),
    ...Array.from({ length: total - 1 }, (_item, index) => user(index + 2)),
  );
}

function none() {
  const api = usersApi();
  api.overrides.list = () => Response.json({ items: [], total: 0 });

  return api;
}

function pagination() {
  return page.getByRole("navigation", { name: "Pages of users" });
}

function nextPage() {
  return pagination().getByRole("link", { name: "Next" });
}

function sortOf(column: string) {
  return page
    .getByRole("button", { exact: true, name: column })
    .element()
    .closest("th")
    ?.getAttribute("aria-sort");
}

function queryOf(api: UsersApi, call = 0) {
  return api.sent("list")[call]?.url.searchParams;
}

function lastQuery(api: UsersApi) {
  return api.sent("list").at(-1)?.url.searchParams;
}

async function openUser(api: UsersApi, id = ada.id) {
  return await open(`/admin/users/${id}`, api);
}

async function confirmSuspension(): Promise<void> {
  await page.getByRole("button", { name: "Suspend" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Suspend user" }).click();
}

/** The heading of the User in the page, not the title of its top bar. */
function userHeading(name: string) {
  return page.getByRole("heading", { level: 2, name });
}

function summary() {
  return page.getByRole("region", { name: "Summary" });
}

function said() {
  return page
    .getByRole("status")
    .elements()
    .map((status) => status.textContent)
    .filter((text) => text !== "");
}

function previous() {
  return pagination().getByRole("link", { name: "Previous" });
}

function currentPages() {
  return pagination()
    .getByRole("link")
    .elements()
    .filter((link) => link.checkVisibility())
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.getAttribute("aria-label"));
}

function detailOf(term: string) {
  return page.getByRole("term").filter({ hasText: term }).element().nextElementSibling?.textContent;
}

function terms() {
  return page
    .getByRole("term")
    .elements()
    .map((term) => term.textContent);
}

const changeFailed = "Could not change the user. Try again.";

function columnPicker() {
  return page.getByRole("button", { name: "Columns" });
}

function headerOf(title: string) {
  return page.getByRole("table").getByText(title, { exact: true });
}

/** Nine full pages of Users, the same page whichever is asked. */
function ninePages() {
  const api = twoPages();
  api.overrides.list = async (request) => {
    const response = await api.answer.list(request);
    const listed = await response.text();
    const { items } = await Effect.runPromise(decodeItems(listed));

    return Response.json({ items, total: defaultPageSize * 9 });
  };

  return api;
}

function footerOfTable() {
  return elementOf(HTMLElement, pagination().element().closest("[data-slot=data-table-footer]"));
}

function scrollerOfTable() {
  return elementOf(
    HTMLElement,
    page.getByRole("table").element().closest("[data-slot=scroll-area-viewport]"),
  );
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

  it("adds a filter on the Role from its header, and keeps the Role chosen in the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users?page=2", api);
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    api.overrides.list = () => Response.json({ items: [user(1, "admin")], total: 1 });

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
    api.overrides.list = failed;
    await open("/admin/users", api);

    await expect
      .element(page.getByRole("alert").getByText("Could not load the users"))
      .toBeVisible();

    delete api.overrides.list;
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();
  });

  it("asks the API once the typing pauses, from the first page, and keeps the search in the URL", async () => {
    expect.hasAssertions();

    const api = twoPages();
    const { router } = await open("/admin/users?page=2", api);
    await expect.element(page.getByText(`user-${total}@quack.dev`)).toBeVisible();
    const before = api.sent("list").length;
    api.overrides.list = () => Response.json({ items: [user(7)], total: 1 });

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
    api.overrides.get = failed;
    await openUser(api);
    await expect
      .element(page.getByRole("alert").getByText("Could not load the user"))
      .toBeVisible();

    delete api.overrides.get;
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
    api.overrides.update = failed;
    await openUser(api);

    await page.getByRole("button", { name: "Reactivate" }).click();

    await expect.element(page.getByRole("alert").getByText(changeFailed)).toBeVisible();
  });

  it("stops saying a change failed once another one starts", async () => {
    expect.hasAssertions();

    const api = usersApi(ada);
    api.overrides.update = failed;
    await openUser(api);
    await page.getByRole("button", { name: "Remove admin" }).click();
    await expect.element(page.getByText(changeFailed)).toBeVisible();

    delete api.overrides.update;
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
    api.overrides.update = failed;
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
    api.overrides.update = failed;
    await openUser(api);
    await page.getByRole("button", { name: "Suspend" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Suspend user" }).click();
    await expect.element(dialog.getByRole("alert").getByText(changeFailed)).toBeVisible();

    delete api.overrides.update;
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
    api.overrides.remove = failed;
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
    api.overrides.remove = (request) => notFound(idOf(request));
    const { router } = await openUser(api);

    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete user" }).click();

    await expect.poll(() => router.state.location.pathname).toBe("/admin/users");
  });
});
