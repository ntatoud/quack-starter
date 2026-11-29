import { useState } from "react";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  DataTable,
  DataTablePagination,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf, slot } from "@quack/ui/testing/dom";
import { sortSaid, emptySaid, headerHeight } from "#/data-table/fixtures.tsx";
import type { Paged } from "#/data-table/fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

function rowsOf(count: number) {
  return Array.from({ length: count }, (_item, index) => ({
    id: String(index),
    name: `Row ${index}`,
  }));
}

describe("the DataTable with useDataTable", () => {
  it("scrolls back to the top on another page", async () => {
    expect.hasAssertions();

    function Table() {
      const store = useMemoryDataTableStore<Paged>();

      const table = useDataTable({
        defaultSorting: { column: "name", direction: "asc" },
        store,
      });

      return (
        <div className="flex h-75 flex-col">
          <DataTable
            table={table}
            columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
            data={Array.from({ length: 30 }, (_item, index) => ({
              name: `Row ${table.page}.${index}`,
            }))}
            footer={<DataTablePagination table={table} pages={2} aria-label="Pages" />}
          />
        </div>
      );
    }

    await render(<Table />);
    const viewport = slot("scroll-area-viewport");
    await expect.element(page.getByText("Row 1.0", { exact: true })).toBeVisible();
    viewport.scrollTop = 300;
    await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0);

    await page.getByRole("button", { name: "Page 2" }).click();

    await expect.element(page.getByText("Row 2.0", { exact: true })).toBeVisible();
    await expect.poll(() => viewport.scrollTop).toBe(0);
  });

  it("keeps its scroll when rows are added at the end of a virtual table", async () => {
    expect.hasAssertions();

    function Table() {
      const [rows, setRows] = useState(() => rowsOf(100));

      return (
        <>
          <button
            type="button"
            onClick={() => {
              setRows(rowsOf(200));
            }}
          >
            Load more
          </button>
          <div className="flex h-75 flex-col">
            <DataTable
              columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
              data={rows}
              getRowId={(row) => row.id}
              virtual={{ rowHeight: 37 }}
            />
          </div>
        </>
      );
    }

    await render(<Table />);
    const viewport = slot("scroll-area-viewport");
    viewport.scrollTop = 1000;
    await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0);
    const before = viewport.scrollTop;

    await page.getByRole("button", { name: "Load more" }).click();

    await expect.element(page.getByRole("table")).toHaveAttribute("aria-rowcount", "201");
    expect(viewport.scrollTop).toBe(before);
  });

  it("says the new sorting aloud", async () => {
    expect.hasAssertions();

    function Table() {
      const store = useMemoryDataTableStore<Paged>();

      const table = useDataTable({
        defaultSorting: { column: "name", direction: "asc" },
        store,
      });

      return (
        <DataTable
          table={table}
          columns={[{ accessorKey: "name", id: "name", sortable: true, title: "Name" }]}
          data={[{ name: "Ada" }]}
        />
      );
    }

    await render(<Table />);
    await expect.poll(sortSaid).toBe("");

    await page.getByRole("button", { name: "Name" }).click();
    await page.getByRole("menuitemradio", { name: "Descending" }).click();

    await expect.poll(sortSaid).toBe("Sorted by Name, descending");
    expect(emptySaid()).toBe("");
  });
});

describe("the DataTable rows, a page at a time", () => {
  it("moves the focus a viewport of rows down and up, and keeps Space from scrolling", async () => {
    expect.hasAssertions();

    await render(
      <div className="flex h-75 flex-col">
        <DataTable
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={Array.from({ length: 30 }, (_item, index) => ({
            id: String(index),
            name: `Row ${index}`,
          }))}
          getRowId={(row) => row.id}
          onRowClick={vi.fn<() => void>()}
        />
      </div>,
    );
    const first = page.getByRole("row", { exact: true, name: "Row 0" });
    await expect.element(first).toBeVisible();
    const row = elementOf(HTMLElement, first.element());
    row.focus();
    const viewport = slot("scroll-area-viewport");
    const header = headerHeight();
    const shown = Math.floor((viewport.clientHeight - header) / row.offsetHeight);
    expect(shown).toBeGreaterThan(1);

    const space = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: " ",
    });

    row.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);

    await userEvent.keyboard("{PageDown}");
    await expect
      .element(page.getByRole("row", { exact: true, name: `Row ${shown}` }))
      .toHaveFocus();
    await userEvent.keyboard("{PageDown}");
    await expect
      .element(page.getByRole("row", { exact: true, name: `Row ${shown * 2}` }))
      .toHaveFocus();
    await userEvent.keyboard("{PageUp}");
    await expect
      .element(page.getByRole("row", { exact: true, name: `Row ${shown}` }))
      .toHaveFocus();
  });
});

describe("the DataTable rows, a page at a time, in a table taller than the window", () => {
  it("moves the focus by the rows the window shows, not to the end", async () => {
    expect.hasAssertions();

    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(width, 300);
    onTestFinished(async () => {
      await page.viewport(width, height);
    });
    await render(
      <DataTable
        columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
        data={Array.from({ length: 50 }, (_item, index) => ({
          id: String(index),
          name: `Row ${index}`,
        }))}
        getRowId={(row) => row.id}
        onRowClick={vi.fn<() => void>()}
      />,
    );
    const first = page.getByRole("row", { exact: true, name: "Row 0" });
    await expect.element(first).toBeVisible();
    const row = elementOf(HTMLElement, first.element());
    row.focus();
    const box = slot("scroll-area-viewport").getBoundingClientRect();
    const header = headerHeight();

    const shown = Math.floor(
      (Math.min(box.bottom, innerHeight) - Math.max(box.top + header, 0)) / row.offsetHeight,
    );

    expect(shown).toBeGreaterThan(1);
    expect(shown).toBeLessThan(20);

    await userEvent.keyboard("{PageDown}");

    await expect
      .element(page.getByRole("row", { exact: true, name: `Row ${shown}` }))
      .toHaveFocus();
  });
});
