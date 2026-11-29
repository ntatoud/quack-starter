import { describe, expect, it, vi } from "vite-plus/test";
import type { DataTableStore } from "@quack/ui/data-table";
import { statesOf, tableOf, memoryStore } from "#/data-table/use-data-table-fixtures.ts";
import type { State } from "#/data-table/use-data-table-fixtures.ts";

vi.setConfig({ testTimeout: 5000 });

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
