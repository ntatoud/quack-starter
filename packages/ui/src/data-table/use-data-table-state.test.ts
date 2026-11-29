import { describe, expect, it, vi } from "vite-plus/test";

import { useDataTable } from "@quack/ui/data-table";
import type { DataTableFilter, DataTableStore, DataTableValue } from "@quack/ui/data-table";

import { renderHook } from "vitest-browser-react";

vi.setConfig({ testTimeout: 5000 });

type State = {
  readonly page?: number;
  readonly size?: number;
  readonly search?: string;
  readonly orderBy?: "name" | "createdAt";
  readonly dir?: "asc" | "desc";
  // `""` as a URL holds it: `?status=`.
  readonly status?: "active" | "invited" | "";
  readonly tags?: readonly string[];
  readonly total?: { readonly min?: number; readonly max?: number };
  readonly ids?: ReadonlySet<string>;
  readonly weights?: ReadonlyMap<string, number>;
  readonly value?: DataTableValue;
  readonly hidden?: readonly string[];
  readonly pinned?: readonly string[];
};

const defaults = { column: "name", direction: "asc" } as const;

function statesOf(updates: readonly { state: State }[]) {
  return updates.map((update) => update.state);
}

/** A filter the table reads only for its emptiness: these tests drive the state, not the toolbar. */
function filterOf<Value extends DataTableValue>(
  isEmpty?: (value: Value) => boolean,
): DataTableFilter<Value> {
  return {
    editor: () => null,
    summary: () => null,
    title: "",
    ...(isEmpty !== undefined && { isEmpty }),
  };
}

/** The table of `store`, rendered once more each time `table()` is called, as on every render of a screen. */
async function tableOf(
  store: DataTableStore<State>,
  {
    defaultPageSize,
    statusIsEmpty,
  }: {
    defaultPageSize?: number;
    statusIsEmpty?: (value: NonNullable<State["status"]>) => boolean;
  } = {},
) {
  const { result, rerender } = await renderHook(() =>
    useDataTable({
      defaultSorting: defaults,
      store,
      ...(defaultPageSize !== undefined && { defaultPageSize }),
      filters: {
        ids: filterOf<ReadonlySet<string>>(),
        status: filterOf(statusIsEmpty),
        tags: filterOf<readonly string[]>(),
        total: filterOf<NonNullable<State["total"]>>(),
        value: filterOf<NonNullable<DataTableValue>>(),
        weights: filterOf<ReadonlyMap<string, number>>(),
      },
    }),
  );

  return async () => {
    await rerender();

    return result.current;
  };
}

const followLink = vi.fn<() => void>();

async function memoryStore(
  initial: State,
  {
    addresses = true,
    ...tableOptions
  }: { addresses?: boolean } & NonNullable<Parameters<typeof tableOf>[1]> = {},
) {
  const updates: { state: State; replace: boolean }[] = [];
  let current = initial;

  const store: DataTableStore<State> = {
    get state() {
      return current;
    },
    update: (change, options) => {
      current = change(current);
      updates.push({ replace: options?.replace ?? false, state: current });
    },
    ...(addresses && {
      link: (next: (state: State) => State) => ({
        href: JSON.stringify(next(initial)),
        onClick: followLink,
      }),
    }),
  };

  const table = await (await tableOf(store, tableOptions))();

  return {
    /** Another state arrives from outside, as on Back. */
    arrive: (state: State) => {
      current = state;
    },
    table,
    updates,
  };
}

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

describe("useDataTable history with a store that lags", () => {
  // A router: `state` is the one it shows, which lags behind the changes it has taken, applied to its newest state.
  async function laggingStore() {
    const updates: { state: State; replace: boolean }[] = [];
    let shown: State = {};
    let newest: State = {};

    const store: DataTableStore<State> = {
      get state() {
        return shown;
      },
      update: (change, options) => {
        newest = change(newest);
        updates.push({ replace: options?.replace ?? false, state: newest });
      },
    };

    const table = await tableOf(store);

    return {
      /** The store shows the newest state at last. */
      land: () => {
        shown = newest;
      },
      /** A render, then a change of one column's visibility on the table it shows. */
      setVisible: async (name: string, visible: boolean): Promise<void> => {
        const current = await table();
        current.setColumnVisible(name, visible);
      },
      /** A render: the table as the store shows it now. */
      table,
      updates,
    };
  }

  it("shows and hides columns in one history entry, though the store has not shown the first change yet", async () => {
    expect.hasAssertions();

    const { table, updates, land, setVisible } = await laggingStore();

    await setVisible("name", false);
    await setVisible("total", false);
    land();
    await table();
    await setVisible("name", true);

    expect(updates).toStrictEqual([
      { replace: false, state: { hidden: ["name"] } },
      { replace: true, state: { hidden: ["name", "total"] } },
      { replace: true, state: { hidden: ["total"] } },
    ]);
  });

  it("pushes a column toggle that follows another change", async () => {
    expect.hasAssertions();

    const { table, updates } = await laggingStore();

    const first = await table();
    first.sort({ column: "createdAt", direction: "desc" });
    const second = await table();
    second.setColumnVisible("name", false);

    expect(updates.map((update) => update.replace)).toStrictEqual([false, false]);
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

describe("useDataTable history with a store that holds more than the table", () => {
  it("merges a search typed in a row, though the store hands `next` keys of another route", async () => {
    expect.hasAssertions();

    const updates: { state: State; replace: boolean }[] = [];
    // The URL holds a key of a child route; the table's state, what its route validated, does not.
    let url: State & { readonly userId?: string } = { userId: "7" };

    const store: DataTableStore<State> = {
      get state() {
        const { userId: _userId, ...state } = url;

        return state;
      },
      update: (change, { replace = false } = {}) => {
        url = change(url);
        updates.push({ replace, state: url });
      },
    };

    const table = await tableOf(store);

    for (const text of ["a", "ad", "ada"]) {
      const rendered = await table();
      rendered.searchText(text);
    }

    expect(updates.map((update) => update.replace)).toStrictEqual([false, true, true]);
    expect(updates.at(-1)?.state).toStrictEqual({ search: "ada", userId: "7" });
  });
});

describe("useDataTable history origin", () => {
  it("pushes the change of a run that brings the field back to where the run started, so Back finds the run", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({});

    table.searchText("a");
    table.searchText("ab");
    table.searchText("abc");
    table.searchText("");

    expect(updates).toStrictEqual([
      { replace: false, state: { search: "a" } },
      { replace: true, state: { search: "ab" } },
      { replace: true, state: { search: "abc" } },
      { replace: false, state: {} },
    ]);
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

describe("useDataTable pinned columns", () => {
  it("pins columns in the order they were pinned, in one history entry for a run", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ page: 2 });

    table.setColumnPinned("createdAt", true);
    table.setColumnPinned("name", true);

    expect(table.pinnedColumns).toStrictEqual([]);
    expect(updates).toStrictEqual([
      { replace: false, state: { page: 2, pinned: ["createdAt"] } },
      { replace: true, state: { page: 2, pinned: ["createdAt", "name"] } },
    ]);
    await expect(memoryStore({ pinned: ["createdAt", "name"] })).resolves.toHaveProperty(
      "table.pinnedColumns",
      ["createdAt", "name"],
    );
  });

  it("unpins a column, and leaves pinned out of the state once none is left", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ pinned: ["createdAt", "name"] });

    table.setColumnPinned("createdAt", false);
    table.setColumnPinned("name", false);

    expect(statesOf(updates)).toStrictEqual([{ pinned: ["name"] }, {}]);
  });

  it("shows a hidden column it pins", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ hidden: ["name", "createdAt"] });

    table.setColumnPinned("name", true);

    expect(statesOf(updates)).toStrictEqual([{ hidden: ["createdAt"], pinned: ["name"] }]);
  });

  it("unpins a column it hides", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ pinned: ["name", "createdAt"] });

    table.setColumnVisible("name", false);

    expect(statesOf(updates)).toStrictEqual([{ hidden: ["name"], pinned: ["createdAt"] }]);
  });

  it("keeps pins out of what the rows depend on", async () => {
    expect.hasAssertions();

    async function keys(state: State) {
      const { table } = await memoryStore(state);

      return [table.filtersKey, table.rowsKey, table.isFiltered];
    }

    const unpinned = await keys({});

    await expect(keys({ pinned: ["name"] })).resolves.toStrictEqual(unpinned);
  });
});

describe("useDataTable options", () => {
  it("reads the size of a page from defaultPageSize while the state does not say, and leaves it out", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ page: 2, size: 50 }, { defaultPageSize: 25 });

    table.setPageSize(25);

    expect(statesOf(updates)).toStrictEqual([{}]);
    await expect(memoryStore({}, { defaultPageSize: 25 })).resolves.toHaveProperty(
      "table.pageSize",
      25,
    );
  });

  it("drops a filter that its isEmpty says is empty", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore(
      { status: "active" },
      { statusIsEmpty: (value) => value === "invited" },
    );

    table.filter("status", "invited");

    expect(statesOf(updates)).toStrictEqual([{}]);
  });
});

describe("useDataTable filters of a Map", () => {
  it("counts a Map by what it holds, not the order it was filled in", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({
      weights: new Map([
        ["a", 1],
        ["b", 2],
      ]),
    });

    table.filter(
      "weights",
      new Map([
        ["b", 2],
        ["a", 1],
      ]),
    );

    expect(updates).toStrictEqual([]);

    table.filter("weights", new Map([["a", 3]]));
    expect(statesOf(updates)).toStrictEqual([{ weights: new Map([["a", 3]]) }]);
  });
});

describe("useDataTable filter from the current value", () => {
  it("computes the value from the one the store holds", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ tags: ["vip"] });

    table.filter("tags", (tags = []) => [...tags, "beta"]);

    expect(statesOf(updates)).toStrictEqual([{ tags: ["vip", "beta"] }]);
  });

  it("writes nothing when the value computed is the one held", async () => {
    expect.hasAssertions();

    const { table, updates } = await memoryStore({ tags: ["vip"] });

    table.filter("tags", (tags) => tags);

    expect(updates).toStrictEqual([]);
  });
});
