import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  DataTable,
  DataTablePagination,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf, slot } from "@quack/ui/testing/dom";
import { columnsOf } from "#/data-table/fixtures.tsx";
import type { Paged } from "#/data-table/fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

/** The rows a Tab reaches: one at a time. */
function tabbableRows() {
  return [...document.querySelectorAll<HTMLTableRowElement>("tbody tr")].filter(
    (row) => row.tabIndex === 0,
  );
}

function keyboardRow(name: string) {
  return page.getByRole("row", { name });
}

function tabbableNames() {
  return tabbableRows().map((element) => element.textContent);
}

describe("the DataTable rows from the keyboard", () => {
  it("makes one row a stop of the Tab key, moves between rows with the arrows, Home and End, and opens one with Enter", async () => {
    expect.hasAssertions();

    const onRowClick = vi.fn<(name: string, type: string) => void>();
    const names = ["Ada", "Alan", "Grace", "Linus"];
    await render(
      <>
        <button type="button">Before</button>
        <DataTable
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={names.map((name) => ({ id: name, name }))}
          getRowId={(person) => person.id}
          onRowClick={(person, event) => {
            onRowClick(person.name, event.type);
          }}
        />
      </>,
    );

    expect(tabbableNames()).toStrictEqual(["Ada"]);
    await expect
      .element(keyboardRow("Ada"))
      .toHaveAccessibleDescription("Enter opens a row; the arrow keys move between rows.");
    await page.getByRole("button", { name: "Before" }).click();
    await userEvent.tab();
    await expect.element(keyboardRow("Ada")).toHaveFocus();

    await userEvent.keyboard("{ArrowDown}");
    await expect.element(keyboardRow("Alan")).toHaveFocus();
    await userEvent.keyboard("{End}");
    await expect.element(keyboardRow("Linus")).toHaveFocus();
    expect(tabbableNames()).toStrictEqual(["Linus"]);
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(keyboardRow("Linus")).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await expect.element(keyboardRow("Ada")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
    await expect.element(keyboardRow("Alan")).toHaveFocus();

    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledWith("Alan", "keydown");
  });
});

describe("the DataTable virtual rows from the keyboard", () => {
  async function setupVirtual() {
    await render(
      <div className="flex h-75 flex-col">
        <DataTable
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={Array.from({ length: 1000 }, (_item, index) => ({
            id: String(index),
            name: `Row ${index}`,
          }))}
          getRowId={(row) => row.id}
          virtual={{ rowHeight: 37 }}
          onRowClick={vi.fn<() => void>()}
        />
      </div>,
    );
    const first = page.getByRole("row", { exact: true, name: "Row 0" });
    await expect.element(first).toBeVisible();

    return { first, viewport: slot("scroll-area-viewport") };
  }

  function tabbable() {
    return tabbableRows().map((row) => row.dataset["rowIndex"]);
  }

  function firstRendered() {
    return document.querySelector<HTMLElement>("tr[data-row-index]")?.dataset["rowIndex"];
  }

  /** The first row wholly in view, below the sticky header: not one of the rows rendered above it. */
  function firstInView() {
    const head = elementOf(HTMLElement, document.querySelector("thead")).getBoundingClientRect()
      .bottom;

    return [...document.querySelectorAll<HTMLElement>("tr[data-row-index]")].find(
      (row) => row.getBoundingClientRect().top >= head - 0.5,
    )?.dataset["rowIndex"];
  }

  it("gives the focus to the scroll area when the focused row scrolls out", async () => {
    expect.hasAssertions();

    const { viewport, first } = await setupVirtual();
    elementOf(HTMLElement, first.element()).focus();
    await expect.element(first).toHaveFocus();

    viewport.scrollTop = 10_000;

    await expect.poll(() => document.activeElement).toBe(viewport);
  });

  it("makes the first row in view a stop of the Tab key once the last focused is out of view", async () => {
    expect.hasAssertions();

    const { viewport, first } = await setupVirtual();
    elementOf(HTMLElement, first.element()).focus();
    viewport.scrollTop = 10_000;
    await expect.poll(firstRendered).not.toBe("0");

    await expect.poll(tabbable).toEqual([firstInView()]);
    // Not a row rendered above the view, for the overscan.
    expect(firstInView()).not.toBe(firstRendered());
  });
});

describe("the DataTable focus", () => {
  it("gives the focus of its empty state to the scroll area once rows come", async () => {
    expect.hasAssertions();

    function table(rows: number) {
      return (
        <DataTable
          columns={columnsOf(1)}
          data={Array.from({ length: rows }, (_item, index) => ({ id: String(index) }))}
          empty={<button type="button">Retry</button>}
        />
      );
    }

    const screen = await render(table(0));
    await page.getByRole("button", { name: "Retry" }).click();
    await expect.element(page.getByRole("button", { name: "Retry" })).toHaveFocus();

    await screen.rerender(table(3));

    await expect.poll(() => document.activeElement).toBe(slot("scroll-area-viewport"));
  });

  it("keeps the last row of a virtual table in view once End reaches it", async () => {
    expect.hasAssertions();

    await render(
      <div className="flex h-75 flex-col">
        <DataTable
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={Array.from({ length: 1000 }, (_item, index) => ({
            id: String(index),
            name: `Row ${index}`,
          }))}
          getRowId={(row) => row.id}
          virtual={{ rowHeight: 37 }}
          onRowClick={vi.fn<() => void>()}
        />
      </div>,
    );
    const first = page.getByRole("row", { exact: true, name: "Row 0" });
    await expect.element(first).toBeVisible();
    elementOf(HTMLElement, first.element()).focus();

    await userEvent.keyboard("{End}");

    const last = page.getByRole("row", { exact: true, name: "Row 999" });
    await expect.element(last).toHaveFocus();
    await expect
      .poll(
        () =>
          last.element().getBoundingClientRect().bottom -
          slot("scroll-area-viewport").getBoundingClientRect().bottom,
      )
      .toBeLessThanOrEqual(0.5);
  });
});

describe("the DataTable focus on rows that go", () => {
  it("gives the focus to the scroll area when the focused row is removed", async () => {
    expect.hasAssertions();

    function table(names: readonly string[]) {
      return (
        <DataTable
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={names.map((name) => ({ name }))}
          getRowId={(row) => row.name}
          onRowClick={vi.fn<() => void>()}
        />
      );
    }

    const screen = await render(table(["Ada", "Alan", "Grace"]));
    const alan = page.getByRole("row", { name: "Alan" });
    elementOf(HTMLElement, alan.element()).focus();
    await expect.element(alan).toHaveFocus();

    await screen.rerender(table(["Ada", "Grace"]));

    await expect.poll(() => document.activeElement).toBe(slot("scroll-area-viewport"));
  });

  it("gives the focus to the scroll area when the row of a focused action is removed, rows that open nothing too", async () => {
    expect.hasAssertions();

    function table(names: readonly string[]) {
      return (
        <DataTable
          columns={[
            { accessorKey: "name", id: "name", title: "Name" },
            {
              cell: ({ row }) => <button type="button">Delete {row.original.name}</button>,
              id: "actions",
            },
          ]}
          data={names.map((name) => ({ name }))}
          getRowId={(row) => row.name}
        />
      );
    }

    const screen = await render(table(["Ada", "Alan", "Grace"]));
    const remove = page.getByRole("button", { name: "Delete Alan" });
    elementOf(HTMLElement, remove.element()).focus();
    await expect.element(remove).toHaveFocus();

    await screen.rerender(table(["Ada", "Grace"]));

    await expect.poll(() => document.activeElement).toBe(slot("scroll-area-viewport"));
  });

  it("makes the first row the stop of the Tab key again on another page, rows keyed by their index", async () => {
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
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={Array.from({ length: 5 }, (_item, index) => ({
            name: `Row ${table.page}.${index}`,
          }))}
          onRowClick={vi.fn<() => void>()}
          footer={<DataTablePagination table={table} pages={2} aria-label="Pages" />}
        />
      );
    }

    await render(<Table />);

    function tabbable() {
      return tabbableRows().map((row) => row.textContent);
    }

    elementOf(HTMLElement, page.getByRole("row", { name: "Row 1.0" }).element()).focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await expect.poll(tabbable).toEqual(["Row 1.2"]);

    await page.getByRole("button", { name: "Next" }).click();

    await expect.element(page.getByRole("row", { name: "Row 2.0" })).toBeVisible();
    expect(tabbable()).toStrictEqual(["Row 2.0"]);
  });
});
