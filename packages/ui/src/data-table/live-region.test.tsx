import { useEffect, useLayoutEffect, useState } from "react";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import {
  DataTable,
  DataTableEmptyState,
  DataTableErrorState,
  DataTableLoadingState,
  DataTableToolbar,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { columnsOf, regions, sortSaid, emptySaid } from "#/data-table/fixtures.tsx";
import type { Paged } from "#/data-table/fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

type Searched = {
  readonly search?: string | undefined;
  readonly orderBy?: "name" | undefined;
};

const searchableNames = ["Ada", "Alan", "Grace"];

function Searchable() {
  const store = useMemoryDataTableStore<Searched>();

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    store,
  });

  const searched = table.state.search ?? "";

  return (
    <>
      <DataTableToolbar table={table} search={{ "aria-label": "Search" }} />
      <DataTable
        table={table}
        columns={[
          {
            accessorKey: "name",
            filter: "search",
            id: "name",
            title: "Name",
          },
        ]}
        data={searchableNames.flatMap((name) =>
          name.toLowerCase().includes(searched.toLowerCase()) ? [{ name }] : [],
        )}
        empty={
          <DataTableEmptyState
            searchTerm={searched}
            onReset={() => {
              table.reset();
            }}
          />
        }
      />
    </>
  );
}

/** The text of a slot, which a test sets once it renders. */
interface Ticker {
  set: (text: string) => void;
}

describe("the DataTable live region", () => {
  it("leaves an error to its own alert", async () => {
    expect.hasAssertions();

    function table(rows: number) {
      return (
        <DataTable
          columns={columnsOf(1)}
          data={Array.from({ length: rows }, (_item, index) => ({ id: String(index) }))}
          empty={<DataTableErrorState />}
        />
      );
    }

    const screen = await render(table(2));

    await screen.rerender(table(0));

    await expect.element(page.getByRole("alert")).toBeVisible();
    expect(emptySaid()).toBe("");
  });

  it("offers the search from a column header from the first paint", async () => {
    expect.hasAssertions();

    const seen: boolean[] = [];

    // Reads the header before the browser paints the first frame.
    function FirstFrame() {
      useLayoutEffect(() => {
        requestAnimationFrame(() => {
          seen.push(document.querySelector("thead th button") !== null);
        });
      }, []);

      return null;
    }

    await render(
      <>
        <Searchable />
        <FirstFrame />
      </>,
    );

    await expect.poll(() => seen).toEqual([true]);
  });
});

describe("the DataTable live region, exactly", () => {
  it("says the message of an empty search alone, and again after rows came back", async () => {
    expect.hasAssertions();

    await render(<Searchable />);
    await expect.poll(emptySaid).toBe("");
    const search = page.getByRole("searchbox", { name: "Search" });

    await search.fill("zed");
    await expect.poll(emptySaid).toBe("No results for “zed”");
    expect(sortSaid()).toBe("");
    // Not the button beside the message.
    await expect
      .element(page.getByRole("cell").getByRole("button", { name: "Clear filters" }))
      .toBeVisible();

    await search.fill("");
    await expect.element(page.getByRole("cell", { exact: true, name: "Ada" })).toBeVisible();
    await expect.poll(emptySaid).toBe("");

    await search.fill("zed");
    await expect.poll(emptySaid).toBe("No results for “zed”");
  });

  it("stops saying it is loading once rows come", async () => {
    expect.hasAssertions();

    function table(rows: number) {
      return (
        <DataTable
          columns={columnsOf(1)}
          data={Array.from({ length: rows }, (_item, index) => ({ id: String(index) }))}
          empty={<DataTableLoadingState />}
        />
      );
    }

    const screen = await render(table(0));
    await expect.poll(emptySaid).toBe("Loading…");

    await screen.rerender(table(2));

    await expect.poll(emptySaid).toBe("");
  });

  it("reads the text of an empty slot of its own, but its buttons and links", async () => {
    expect.hasAssertions();

    await render(
      <DataTable
        columns={columnsOf(1)}
        data={[]}
        empty={
          <div>
            Nothing here yet. <button type="button">Add one</button> <a href="#help">Help</a>
          </div>
        }
      />,
    );

    await expect.poll(emptySaid).toBe("Nothing here yet.");
  });
});

describe("the DataTable live region, sorting and loading", () => {
  it("says the sorting and that rows load, then the sorting alone once they came", async () => {
    expect.hasAssertions();

    function Table() {
      const store = useMemoryDataTableStore<Paged>();

      const table = useDataTable({
        defaultSorting: { column: "name", direction: "asc" },
        store,
      });

      // The rows of the sorting asked for load until "Finish loading".
      const [loaded, setLoaded] = useState(table.state.dir);

      return (
        <>
          <button
            type="button"
            onClick={() => {
              setLoaded(table.state.dir);
            }}
          >
            Finish loading
          </button>
          <DataTable
            table={table}
            columns={[
              {
                accessorKey: "name",
                id: "name",
                sortable: true,
                title: "Name",
              },
            ]}
            data={[{ name: "Ada" }].filter(() => loaded === table.state.dir)}
            empty={<DataTableLoadingState />}
          />
        </>
      );
    }

    await render(<Table />);
    expect([sortSaid(), emptySaid()]).toStrictEqual(["", ""]);

    await page.getByRole("button", { name: "Name" }).click();
    await page.getByRole("menuitemradio", { name: "Descending" }).click();
    await expect.poll(sortSaid).toBe("Sorted by Name, descending");
    await expect.poll(emptySaid).toBe("Loading…");
    // From here, the sorting is emptySaid once: its region is not written again.
    const writes: MutationRecord[] = [];

    const observer = new MutationObserver((records) => {
      writes.push(...records);
    });

    observer.observe(regions().sorting, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    onTestFinished(() => {
      observer.disconnect();
    });

    await page.getByRole("button", { name: "Finish loading" }).click();
    await expect.element(page.getByRole("cell", { name: "Ada" })).toBeVisible();
    await expect.poll(emptySaid).toBe("");
    expect(sortSaid()).toBe("Sorted by Name, descending");
    expect(writes).toStrictEqual([]);
  });
});

describe("the DataTable live region, an empty slot that changes on its own", () => {
  it("reads the slot again when its text changes", async () => {
    expect.hasAssertions();

    const ticker: Ticker = { set: vi.fn<(text: string) => void>() };

    function Ticker() {
      const [text, setText] = useState("Loading the first batch");
      useEffect(() => {
        ticker.set = setText;
      }, []);

      return <p>{text}</p>;
    }

    await render(<DataTable columns={columnsOf(1)} data={[]} empty={<Ticker />} />);
    await expect.poll(emptySaid).toBe("Loading the first batch");

    ticker.set("Still loading, almost there");

    await expect.poll(emptySaid).toBe("Still loading, almost there");
  });
});
