import { describe, expect, it, vi } from "vite-plus/test";
import type { DataTableValue } from "@quack/ui/data-table";
import { defaults, statesOf, memoryStore } from "#/data-table/use-data-table-fixtures.ts";
import type { State } from "#/data-table/use-data-table-fixtures.ts";

vi.setConfig({ testTimeout: 5000 });

describe("useDataTable()", () => {
  it("answers the sorting of the state, or the default", async () => {
    expect.hasAssertions();

    await expect(memoryStore({})).resolves.toHaveProperty("table.sorting", defaults);
    await expect(memoryStore({ orderBy: "createdAt" })).resolves.toHaveProperty("table.sorting", {
      column: "createdAt",
      direction: "asc",
    });
  });

  it("sorts from the first page, and leaves the default sorting out of the state", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ page: 3, status: "active" });

    table.sort({ column: "createdAt", direction: "desc" });
    table.sort(defaults);

    expect(statesOf(updates)).toStrictEqual([
      { dir: "desc", orderBy: "createdAt", status: "active" },
      { status: "active" },
    ]);
  });

  it("gives a column header its sorting, and sorts by its column", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({
      dir: "desc",
      orderBy: "createdAt",
    });

    expect(table.sortHeader("createdAt").sorted).toBe("desc");
    expect(table.sortHeader("name").sorted).toBeUndefined();
    table.sortHeader("name").onSort("desc");

    expect(statesOf(updates)).toStrictEqual([{ dir: "desc", orderBy: "name" }]);
  });

  it("links to a page, keeping the rest of the state, with no page for the first", async () => {
    expect.hasAssertions();

    const { table } = await memoryStore({ page: 2, status: "active" });

    expect(table.page).toBe(2);
    expect(table.pageLink(3)).toMatchObject({
      href: JSON.stringify({ page: 3, status: "active" }),
    });
    expect(table.pageLink(1)).toMatchObject({ href: JSON.stringify({ status: "active" }) });
    await expect(memoryStore({})).resolves.toHaveProperty("table.page", 1);
  });

  it("has no page links without addresses, and goes to a page all the same", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore(
      { page: 3, status: "active" },
      { addresses: false },
    );

    expect(table.pageLink(2)).toBeUndefined();
    table.goToPage(2);
    table.goToPage(1);

    expect(statesOf(updates)).toStrictEqual([{ page: 2, status: "active" }, { status: "active" }]);
  });

  it("goes to a page in place of the current history entry, on demand", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ page: 3 });

    table.goToPage(4, { replace: true });

    expect(updates).toStrictEqual([{ replace: true, state: { page: 4 } }]);
  });

  it("searches from the first page, in one history entry for the whole search, and drops an empty text", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ page: 2, search: "ada" });

    table.searchText("grace");
    table.searchText("grace h");
    table.searchText("");

    expect(updates).toStrictEqual([
      { replace: false, state: { search: "grace" } },
      { replace: true, state: { search: "grace h" } },
      { replace: true, state: {} },
    ]);
  });

  it("starts a new history entry once the field is no longer as the table left it", async () => {
    expect.hasAssertions();

    const { table, updates, arrive } = await memoryStore({});

    table.searchText("grace");
    arrive({});
    table.searchText("ada");
    table.filter("status", "active");
    table.filter("tags", ["vip"]);
    table.filter("tags", ["vip", "beta"]);

    expect(updates.map((update) => update.replace)).toStrictEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it("pushes a change that follows a move the table did not make, such as a page link", async () => {
    expect.hasAssertions();

    const { table, updates, arrive } = await memoryStore({});

    table.filter("status", "active");
    arrive({ page: 2, status: "active" });
    table.filter("status", "invited");

    expect(updates.map((update) => update.replace)).toStrictEqual([false, false]);
  });

  it("does not write a value the state already holds", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({
      search: "ada",
      status: "active",
      total: { min: 10 },
    });

    table.filter("status", "active");
    table.filter("total", { min: 10 });
    table.searchText("ada");

    expect(updates).toStrictEqual([]);
  });

  it("says whether the search or a filter narrows the rows, and resets them but the sorting", async () => {
    expect.hasAssertions();

    await expect(memoryStore({ orderBy: "createdAt", page: 2 })).resolves.toHaveProperty(
      "table.isFiltered",
      false,
    );
    await expect(memoryStore({ total: {} })).resolves.toHaveProperty("table.isFiltered", false);

    const { table, updates } = await memoryStore({
      orderBy: "createdAt",
      page: 2,
      search: "ada",
      status: "active",
      total: { min: 10 },
    });

    expect(table.isFiltered).toBe(true);
    table.reset();

    expect(updates).toStrictEqual([{ replace: false, state: { orderBy: "createdAt" } }]);
  });

  it("drops a range with neither end, as an empty filter", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ total: { min: 10 } });

    table.filter("total", {});

    expect(statesOf(updates)).toStrictEqual([{}]);
  });

  it.each<{ value: DataTableValue; empty: boolean }>([
    { empty: true, value: { min: undefined } },
    { empty: true, value: { from: undefined, to: undefined } },
    { empty: true, value: new Set() },
    { empty: false, value: { min: 0 } },
    { empty: false, value: new Date(0) },
    { empty: false, value: { from: new Date(0) } },
    { empty: false, value: new Set(["a"]) },
  ])("drops the filter set to $value when it is empty: $empty", async ({ value, empty }) => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ value: "before" });

    table.filter("value", value);

    expect(statesOf(updates)).toStrictEqual([
      Object.fromEntries([["value", value]].filter(() => !empty)),
    ]);
  });

  it("writes a set whose members change", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ ids: new Set(["a"]) });

    table.filter("ids", new Set(["a", "b"]));
    table.filter("ids", new Set(["b", "a"]));

    expect(updates.map((update) => update.state.ids)).toStrictEqual([new Set(["a", "b"])]);
  });

  it("filters from the first page, and drops a filter with no value", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ page: 2, tags: ["vip"] });

    table.filter("status", "invited");
    table.filter("tags", []);
    table.filter("status");

    expect(statesOf(updates)).toStrictEqual([
      { status: "invited", tags: ["vip"] },
      { status: "invited" },
      {},
    ]);
  });
});

describe("useDataTable page size", () => {
  it("answers the size of the state, or the default", async () => {
    expect.hasAssertions();

    await expect(memoryStore({})).resolves.toHaveProperty("table.pageSize", 10);
    await expect(memoryStore({ size: 25 })).resolves.toHaveProperty("table.pageSize", 25);
  });

  it("changes the size and goes back to the first page, leaving the default out", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ page: 3, status: "active" });

    table.setPageSize(50);
    expect(updates.at(-1)?.state).toStrictEqual({ size: 50, status: "active" });

    table.setPageSize(10);
    expect(updates.at(-1)?.state).toStrictEqual({ status: "active" });
  });
});

describe("useDataTable filtersKey", () => {
  it("changes with the search or a filter, not with the page, the sorting or the size", async () => {
    expect.hasAssertions();

    async function key(state: State) {
      const { table } = await memoryStore(state);

      return table.filtersKey;
    }

    const base = await key({ search: "ada", status: "active" });

    await expect(key({ page: 2, search: "ada", size: 50, status: "active" })).resolves.toBe(base);
    await expect(key({ orderBy: "createdAt", search: "ada", status: "active" })).resolves.toBe(
      base,
    );
    await expect(key({ search: "alan", status: "active" })).resolves.not.toBe(base);
    await expect(key({ search: "ada", status: "invited" })).resolves.not.toBe(base);
  });
});

describe("useDataTable columns and sorting", () => {
  it("drops the sorting with the column it sorts by, and goes back to the first page, in the same entry", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ dir: "desc", orderBy: "createdAt", page: 2 });

    table.setColumnVisible("createdAt", false);

    expect(updates).toStrictEqual([{ replace: false, state: { hidden: ["createdAt"] } }]);
  });

  it("keeps the sorting and the page when the default column hides", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ dir: "desc", orderBy: "name", page: 2 });

    table.setColumnVisible("name", false);

    expect(statesOf(updates)).toStrictEqual([
      { dir: "desc", hidden: ["name"], orderBy: "name", page: 2 },
    ]);
  });

  it("shows the column it sorts by: a URL hiding every column can be sorted all the same", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({
      hidden: ["name", "createdAt"],
    });

    table.sort({ column: "createdAt", direction: "desc" });

    expect(statesOf(updates)).toStrictEqual([
      { dir: "desc", hidden: ["name"], orderBy: "createdAt" },
    ]);
  });

  it("keeps the sorting when another column hides", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ orderBy: "createdAt" });

    table.setColumnVisible("name", false);

    expect(statesOf(updates)).toStrictEqual([{ hidden: ["name"], orderBy: "createdAt" }]);
  });
});

describe("useDataTable sorting by a hidden column", () => {
  it("sorts by the default when the URL sorts by a column it hides, and leaves that sorting out of the state", async () => {
    expect.hasAssertions();

    const { table } = await memoryStore({
      dir: "desc",
      hidden: ["createdAt"],
      orderBy: "createdAt",
    });

    expect(table.sorting).toStrictEqual(defaults);
    expect(table.state).toStrictEqual({ hidden: ["createdAt"] });
  });

  it("keeps the sorting of the default column, though hidden", async () => {
    expect.hasAssertions();

    const { table } = await memoryStore({
      dir: "desc",
      hidden: ["name"],
      orderBy: "name",
    });

    expect(table.sorting).toStrictEqual({ column: "name", direction: "desc" });
  });
});

describe.each(["filtersKey", "rowsKey"] as const)("useDataTable %s and empty filters", (name) => {
  it("gives an empty filter the key of no filter", async () => {
    expect.hasAssertions();

    async function key(state: State) {
      const { table } = await memoryStore(state);

      return table[name];
    }

    const none = await key({});

    const empties = [
      await key({ tags: [] }),
      await key({ total: {} }),
      await key({ status: "" }),
      await key({ weights: new Map() }),
    ];

    const filled = [await key({ tags: ["vip"] }), await key({ status: "active" })];

    expect(empties).toStrictEqual([none, none, none, none]);
    expect(filled).not.toContain(none);
  });
});
