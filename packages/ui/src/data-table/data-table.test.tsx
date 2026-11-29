import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactElement } from "react";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { Card } from "@quack/ui/components/card";
import {
  DataTable,
  DataTableEmptyState,
  DataTableErrorState,
  DataTableLoadingState,
  DataTablePagination,
  DataTableToolbar,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import type { DataTableColumn, DataTableColumnFor, DataTableHeaders } from "@quack/ui/data-table";

import { render } from "vitest-browser-react";
import { elementOf, headerButton, slot } from "@quack/ui/testing/dom";

vi.setConfig({ testTimeout: 15_000 });

const nextTask = 0;

function scrollbarPaddingEnd(): number {
  const scrollbar = elementOf(
    HTMLElement,
    document.querySelector("[data-orientation=horizontal][data-slot=scroll-area-scrollbar]"),
  );

  return Number(getComputedStyle(scrollbar).paddingInlineEnd.replace(/px$/u, ""));
}

const rowCount = 10_000;

function rowsOf(count: number) {
  return Array.from({ length: count }, (_item, index) => ({
    id: String(index),
    name: `Row ${index}`,
  }));
}

function columnsOf(count: number, size?: number): readonly DataTableColumn<{ id: string }>[] {
  return Array.from({ length: count }, (_item, index) => {
    const column = {
      cell: () => "value",
      header: `A rather long header ${index}`,
      id: `column-${index}`,
    };

    return size === undefined ? column : { ...column, size };
  });
}

/** The root of the scroll area says whether the content reaches past an edge, and which one the view is at. */
function hasOverflowX(viewport: HTMLElement) {
  return Object.hasOwn(elementOf(HTMLElement, viewport.parentElement).dataset, "overflowX");
}

const atEdge = { end: "atXEnd", start: "atXStart" } as const;

function pastEdge(root: HTMLElement, edge: "start" | "end") {
  return Object.hasOwn(root.dataset, "overflowX") && !Object.hasOwn(root.dataset, atEdge[edge]);
}

/** The live regions of the table: the first says its sorting, the second what its empty slot shows. */
function regions() {
  const found = [...slot("data-table").querySelectorAll<HTMLElement>("output")];
  const [sorting, empty] = found;

  if (found.length !== 2 || sorting === undefined || empty === undefined)
    throw new Error(`${found.length} live regions.`);

  return { empty, sorting };
}

/** What a live region says, as it is: no matcher folding its spaces. */
function sortSaid() {
  return regions().sorting.textContent;
}

function emptySaid() {
  return regions().empty.textContent;
}

/** The text size of a column's header: its button's, or its own when it has none. */
function headerSizeOf(name: string) {
  const header = page.getByRole("columnheader", { exact: true, name }).element();

  return getComputedStyle(header.querySelector("button") ?? header).fontSize;
}

/** The rows a Tab reaches: one at a time. */
function tabbableRows() {
  return [...document.querySelectorAll<HTMLTableRowElement>("tbody tr")].filter(
    (row) => row.tabIndex === 0,
  );
}

function headerHeight() {
  return elementOf(HTMLElement, document.querySelector("thead")).getBoundingClientRect().height;
}

function backgroundOf(element: Element) {
  return getComputedStyle(element).backgroundColor;
}

/** The first number of a color, which for the tints of the rows is their lightness: in light mode they darken the row. */
function lightness(color: string) {
  return Number(color.replace(/^[^(]*\((?<value>[\d.]+).*$/u, "$<value>"));
}

/** Waits until every color change of the rows and their cells has run its course. */
async function rowsSettled() {
  await expect
    .poll(() =>
      [...document.querySelectorAll("tbody tr, tbody td")].some(
        (element) => element.getAnimations().length > 0,
      ),
    )
    .toBe(false);
}

async function setup(columns: number, rows = 1) {
  await render(
    <div className="flex h-75 w-100 flex-col">
      <DataTable
        columns={columnsOf(columns)}
        data={Array.from({ length: rows }, (_item, index) => ({ id: String(index) }))}
      />
    </div>,
  );
  await expect.element(page.getByRole("table")).toBeVisible();

  return {
    shown: (name: "start" | "end") => getComputedStyle(slot(`data-table-overflow-${name}`)).opacity,
    viewport: slot("scroll-area-viewport"),
  };
}

describe("the DataTable", () => {
  it("shades the edge past which columns are hidden, and moves the shade as it scrolls", async () => {
    expect.hasAssertions();

    const { viewport, shown } = await setup(8);

    await expect.poll(() => shown("end")).toBe("1");
    expect(shown("start")).toBe("0");

    // Scrolled to the end again on each try: the columns may still widen as the font loads.
    function toEnd() {
      viewport.scrollLeft = viewport.scrollWidth;
    }

    await expect
      .poll(() => {
        toEnd();

        return shown("start");
      })
      .toBe("1");
    await expect
      .poll(() => {
        toEnd();

        return shown("end");
      })
      .toBe("0");
  });

  it("shades no edge when every column fits", async () => {
    expect.hasAssertions();

    const { shown } = await setup(1);

    await expect.poll(() => shown("end")).toBe("0");
    expect(shown("start")).toBe("0");
  });

  it("keeps the last row above the horizontal scrollbar once scrolled to the bottom", async () => {
    expect.hasAssertions();

    const { viewport } = await setup(8, 30);

    const scrollbar = elementOf(
      HTMLElement,
      document.querySelector("[data-slot=scroll-area-scrollbar][data-orientation=horizontal]"),
    );

    await expect.poll(() => scrollbar.getBoundingClientRect().height).toBeGreaterThan(0);

    viewport.scrollTop = viewport.scrollHeight;

    const rows = page.getByRole("row").elements();
    const lastRow = rows.at(-1)?.getBoundingClientRect();
    expect(lastRow?.bottom).toBeLessThanOrEqual(scrollbar.getBoundingClientRect().top);
  });

  it("builds the header of a titled column: sorting, a shortcut to its filter, and what assistive tech hears", async () => {
    expect.hasAssertions();

    const onSort = vi.fn<(column: string, direction: "asc" | "desc") => void>();
    const openFilter = vi.fn<(key: string) => void>();

    const table: DataTableHeaders<"name", "status"> = {
      // The toolbar shows no search: the header of Name offers none.
      canFilter: (target) => target !== "search",
      openFilter,
      sortHeader: (column) => ({
        onSort: (direction) => {
          onSort(column, direction);
        },
        sorted: "asc",
      }),
      sorting: { column: "name", direction: "asc" },
    };

    await render(
      <DataTable
        table={table}
        label="People"
        columns={[
          {
            accessorKey: "name",
            filter: "search",
            id: "name",
            sortable: true,
            title: "Name",
          },
          {
            accessorKey: "status",
            filter: "status",
            id: "status",
            title: "Status",
          },
          { accessorKey: "note", id: "note", title: "Note" },
        ]}
        data={[{ name: "Ada", note: "", status: "active" }]}
      />,
    );

    await expect.element(page.getByRole("table", { name: "People" })).toBeVisible();
    expect(
      page.getByRole("columnheader", { name: "Name" }).element().getAttribute("aria-sort"),
    ).toBe("ascending");
    await page.getByRole("button", { name: "Name" }).click();
    expect(page.getByRole("menuitem", { name: "Filter" }).elements()).toHaveLength(0);
    await page.getByRole("menuitemradio", { name: "Descending" }).click();
    expect(onSort).toHaveBeenCalledWith("name", "desc");
    await expect.poll(() => page.getByRole("menu").elements()).toHaveLength(0);
    await headerButton("Status").click();
    expect(openFilter).toHaveBeenCalledWith("status");
    expect(page.getByRole("button", { name: "Note" }).elements()).toHaveLength(0);
  });

  it("writes the header of every column at one size: sorted, filtered, or neither", async () => {
    expect.hasAssertions();

    const table: DataTableHeaders<"name", "status"> = {
      openFilter: vi.fn<() => void>(),
      sortHeader: () => ({ onSort: vi.fn<() => void>(), sorted: "asc" }),
      sorting: { column: "name", direction: "asc" },
    };

    await render(
      <DataTable
        table={table}
        columns={[
          { accessorKey: "name", id: "name", sortable: true, title: "Name" },
          { accessorKey: "status", filter: "status", id: "status", title: "Status" },
          { accessorKey: "note", id: "note", title: "Note" },
        ]}
        data={[{ name: "Ada", note: "", status: "active" }]}
      />,
    );
    await expect.element(page.getByRole("table")).toBeVisible();

    expect(headerSizeOf("Name")).toBe(headerSizeOf("Note"));
    expect(headerSizeOf("Status")).toBe(headerSizeOf("Note"));
  });

  it("puts a group's header over its columns, a column outside it across both header rows, and a filter on the group", async () => {
    expect.hasAssertions();

    const onSort = vi.fn<(column: string, direction: "asc" | "desc") => void>();
    const openFilter = vi.fn<(key: string) => void>();

    const table: DataTableHeaders<"net", "price"> = {
      openFilter,
      sortHeader: (column) => ({
        onSort: (direction) => {
          onSort(column, direction);
        },
        sorted: "desc",
      }),
      sorting: { column: "net", direction: "desc" },
    };

    await render(
      <DataTable
        table={table}
        columns={[
          { accessorKey: "name", id: "name", title: "Name" },
          {
            columns: [
              {
                accessorKey: "net",
                id: "net",
                sortable: true,
                title: "Excl. VAT",
              },
              { accessorKey: "gross", id: "gross", title: "Incl. VAT" },
            ],
            filter: "price",
            id: "prices",
            title: "Price",
          },
        ]}
        data={[{ gross: 120, name: "Desk", net: 100 }]}
      />,
    );

    const group = page.getByRole("columnheader", { name: "Price" }).element();
    const name = page.getByRole("columnheader", { name: "Name" }).element();
    const net = page.getByRole("columnheader", { name: "Excl. VAT" }).element();
    expect([
      group.getAttribute("colspan"),
      group.getAttribute("scope"),
      name.getAttribute("rowspan"),
      net.getAttribute("aria-sort"),
    ]).toStrictEqual(["2", "colgroup", "2", "descending"]);
    await expect.element(page.getByRole("cell", { name: "120" })).toBeVisible();
    await page.getByRole("button", { name: "Excl. VAT" }).click();
    await page.getByRole("menuitemradio", { name: "Ascending" }).click();
    await expect.poll(() => page.getByRole("menu").elements()).toHaveLength(0);
    await headerButton("Price").click();
    expect(page.getByRole("menu").elements()).toHaveLength(0);
    expect([onSort.mock.calls, openFilter.mock.calls]).toStrictEqual([
      [["net", "asc"]],
      [["price"]],
    ]);
  });

  it("renders only the rows in view once virtual, and tells assistive tech where each one stands", async () => {
    expect.hasAssertions();

    await render(
      <div className="flex h-75 flex-col">
        <DataTable
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={Array.from({ length: rowCount }, (_item, index) => ({
            name: `Row ${index}`,
          }))}
          label="Rows"
          virtual={{ rowHeight: 37 }}
        />
      </div>,
    );

    await expect.element(page.getByRole("cell", { exact: true, name: "Row 0" })).toBeVisible();
    expect(page.getByRole("table").element().getAttribute("aria-rowcount")).toBe(
      String(rowCount + 1),
    );
    expect(page.getByRole("row").elements().length).toBeLessThan(50);

    slot("scroll-area-viewport").scrollTop = slot("scroll-area-viewport").scrollHeight;

    const last = page.getByRole("row", { name: `Row ${rowCount - 1}` });
    await expect.element(last).toBeVisible();
    expect(last.element().getAttribute("aria-rowindex")).toBe(String(rowCount + 1));
    expect(page.getByRole("cell", { exact: true, name: "Row 0" }).elements()).toHaveLength(0);
  });
});

interface Person {
  readonly name: string;
  readonly role: string;
  readonly team: string;
}

type People = {
  readonly orderBy?: "name" | undefined;
  readonly role?: "admin" | undefined;
  readonly team?: "core" | undefined;
};

describe("the DataTable with onRowClick", () => {
  interface Clickable {
    id: string;
    name: string;
  }

  const people: readonly Clickable[] = [
    { id: "p-1", name: "Ada" },
    { id: "p-2", name: "Alan" },
  ];

  async function setupClickable() {
    const onRowClick = vi.fn<(id: string) => void>();
    const onAction = vi.fn<(id: string) => void>();

    const columns: readonly DataTableColumn<Clickable>[] = [
      { accessorKey: "name", id: "name", title: "Name" },
      {
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => {
              onAction(row.original.id);
            }}
          >
            Edit {row.original.name}
          </button>
        ),
        header: () => <span className="sr-only">Actions</span>,
        id: "actions",
        sticky: "end",
      },
    ];

    await render(
      <DataTable
        columns={columns}
        data={people}
        label="People"
        getRowId={(person) => person.id}
        onRowClick={(person) => {
          onRowClick(person.id);
        }}
      />,
    );

    return { onAction, onRowClick };
  }

  it("opens a row clicked anywhere, and from the keyboard with Enter", async () => {
    expect.hasAssertions();

    const { onRowClick } = await setupClickable();

    await page.getByRole("cell", { exact: true, name: "Alan" }).click();
    expect(onRowClick).toHaveBeenLastCalledWith("p-2");

    const firstRow = page.getByRole("row", { name: /Ada/u });
    elementOf(HTMLElement, firstRow.element()).focus();
    await expect.element(firstRow).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenLastCalledWith("p-1");
  });

  it("leaves the controls of a row to their own action", async () => {
    expect.hasAssertions();

    const { onRowClick, onAction } = await setupClickable();

    await page.getByRole("button", { name: "Edit Ada" }).click();

    expect(onAction).toHaveBeenCalledWith("p-1");
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("keeps the actions column at the end while the others scroll", async () => {
    expect.hasAssertions();

    await setupClickable();

    const cell = elementOf(
      HTMLElement,
      page.getByRole("button", { name: "Edit Ada" }).element().parentElement,
    );

    expect(getComputedStyle(cell).position).toBe("sticky");
  });
});

describe("the DataTable inside a page that scrolls", () => {
  it("lets the wheel scroll the page over a table that has nothing to scroll", async () => {
    expect.hasAssertions();

    await render(
      <div className="h-[300vh]">
        <DataTable columns={columnsOf(2)} data={[{ id: "0" }]} />
      </div>,
    );
    const viewport = slot("scroll-area-viewport");
    document.scrollingElement?.scrollTo({ top: 0 });

    await userEvent.wheel(viewport, { direction: "down" });

    await expect.poll(() => document.documentElement.scrollTop).toBeGreaterThan(0);
  });
});

describe("the DataTable right to left", () => {
  it("shades the edges by start and end, which flip as it scrolls to its far end", async () => {
    expect.hasAssertions();

    await render(
      <div dir="rtl" className="flex h-75 w-100 flex-col">
        {/* Whole-pixel widths: ui-sdk leaves a right-to-left view 1px short of its far end, as the layout rounds. */}
        <DataTable columns={columnsOf(8, 200)} data={[{ id: "0" }]} />
      </div>,
    );
    await expect.element(page.getByRole("table")).toBeVisible();
    const viewport = slot("scroll-area-viewport");
    const root = elementOf(HTMLElement, viewport.parentElement);

    function shown(name: "start" | "end") {
      return getComputedStyle(slot(`data-table-overflow-${name}`)).opacity;
    }

    await expect.poll(() => shown("end")).toBe("1");
    expect(pastEdge(root, "start")).toBe(false);
    // The end of a right-to-left row is on the left, and its shade fades toward the right.
    const end = slot("data-table-overflow-end");
    expect(end.getBoundingClientRect().left).toBe(root.getBoundingClientRect().left);
    expect(getComputedStyle(end).backgroundImage).toContain("to right");

    // Right to left, the far end is a negative scroll.
    function toEnd() {
      viewport.scrollLeft = -viewport.scrollWidth;
    }

    await expect
      .poll(() => {
        toEnd();

        return shown("start");
      })
      .toBe("1");
    await expect
      .poll(() => {
        toEnd();

        return shown("end");
      })
      .toBe("0");
    expect(pastEdge(root, "start")).toBe(true);
    expect(pastEdge(root, "end")).toBe(false);
  });
});

describe("the DataTable with no row", () => {
  it("keeps its empty state in view in a table wider than the screen", async () => {
    expect.hasAssertions();

    await render(
      <div className="flex h-75 w-100 flex-col">
        <DataTable columns={columnsOf(8)} data={[]} empty={<span>Nothing here</span>} />
      </div>,
    );
    // In the body: the table's live region says it too.
    const text = page.getByRole("rowgroup").last().getByText("Nothing here");
    await expect.element(text).toBeVisible();
    const viewport = slot("scroll-area-viewport");

    function inView() {
      const box = text.element().getBoundingClientRect();
      const frame = viewport.getBoundingClientRect();

      return Math.min(box.left - frame.left, frame.right - box.right) >= 0;
    }

    await expect.poll(inView).toBe(true);
    expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth);
    viewport.scrollLeft = viewport.scrollWidth;
    await expect.poll(() => [viewport.scrollLeft > 0, inView()]).toStrictEqual([true, true]);
  });
});

describe("the DataTable layout", () => {
  it("says when it is busy, sets a column at the end, and gives a column its size", async () => {
    expect.hasAssertions();

    await render(
      <DataTable
        busy
        columns={[
          {
            accessorKey: "name",
            id: "name",
            size: 240,
            title: "Name",
          },
          {
            accessorKey: "amount",
            align: "end",
            id: "amount",
            title: "Amount",
          },
        ]}
        data={[{ amount: 12, name: "Ada" }]}
      />,
    );

    const name = page.getByRole("columnheader", { name: "Name" });
    await expect.element(name).toBeVisible();
    expect(name.element().getBoundingClientRect().width).toBe(240);
    expect(getComputedStyle(page.getByRole("cell", { name: "12" }).element()).textAlign).toBe(
      "end",
    );
    expect(page.getByRole("rowgroup").last().element().getAttribute("aria-busy")).toBe("true");
    // Busy once, on the rows: not on the table around them too.
    expect(document.querySelectorAll("[aria-busy]")).toHaveLength(1);
  });

  it("shows every column when the state hides them all", async () => {
    expect.hasAssertions();

    await render(
      <DataTable
        table={{
          hiddenColumns: ["name", "role"],
          openFilter: vi.fn<() => void>(),
          sortHeader: () => ({ onSort: vi.fn<() => void>(), sorted: undefined }),
          sorting: { column: "name", direction: "asc" },
        }}
        columns={[
          { accessorKey: "name", id: "name", title: "Name" },
          { accessorKey: "role", id: "role", title: "Role" },
        ]}
        data={[{ name: "Ada", role: "admin" }]}
      />,
    );

    await expect.element(page.getByRole("cell", { name: "admin" })).toBeVisible();
    expect(page.getByRole("columnheader").elements()).toHaveLength(2);
  });
});

type Paged = {
  readonly page?: number | undefined;
  readonly orderBy?: "name" | undefined;
  readonly dir?: "asc" | "desc" | undefined;
};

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

describe("the DataTable details", () => {
  it("does not light up the row of its empty state on hover", async () => {
    expect.hasAssertions();

    await render(<DataTable columns={columnsOf(2)} data={[]} empty="Nothing" />);
    const row = page.getByRole("row").last();
    await expect.element(row).toHaveTextContent("Nothing");

    await row.hover();

    const element = row.element();
    expect(getComputedStyle(element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // No transition toward another color has started.
    expect(element.getAnimations()).toHaveLength(0);
  });

  it("draws one line under its sticky header, not two", async () => {
    expect.hasAssertions();

    await render(<DataTable columns={columnsOf(2)} data={[{ id: "0" }]} />);
    const headerRow = page.getByRole("row").first();
    await expect.element(headerRow).toBeVisible();

    expect(getComputedStyle(headerRow.element()).borderBottomWidth).toBe("0px");
    const cell = page.getByRole("columnheader").first().element();
    expect(getComputedStyle(cell).boxShadow).toMatch(/inset/u);
  });

  it("shades the edge beside a column held at the end, not under it, and runs the scrollbar beside it", async () => {
    expect.hasAssertions();

    await render(
      <div className="flex h-75 w-100 flex-col">
        <DataTable
          columns={[
            ...columnsOf(8),
            {
              cell: () => "Edit",
              header: () => "Actions",
              id: "actions",
              sticky: "end",
            },
          ]}
          data={[{ id: "0" }]}
        />
      </div>,
    );
    await expect.element(page.getByRole("table")).toBeVisible();
    const root = elementOf(HTMLElement, slot("scroll-area-viewport").parentElement);

    await expect.poll(() => pastEdge(root, "end")).toBe(true);
    expect(Object.hasOwn(slot("data-table").dataset, "stickyEnd")).toBe(true);

    const held = elementOf(
      HTMLTableCellElement,
      document.querySelector("thead th[data-sticky=end]"),
    ).getBoundingClientRect();

    await expect
      .poll(() => slot("data-table-overflow-end").getBoundingClientRect().right)
      .toBeCloseTo(held.left, 0);
    await expect.poll(() => getComputedStyle(slot("data-table-overflow-end")).opacity).toBe("1");

    expect(scrollbarPaddingEnd()).toBeCloseTo(held.width, 0);
  });

  it("keeps a scroll past its end to itself only when it has rows to scroll", async () => {
    expect.hasAssertions();

    const screen = await render(
      <div className="flex h-75 flex-col">
        <DataTable
          columns={columnsOf(1)}
          data={Array.from({ length: 30 }, (_item, index) => ({ id: String(index) }))}
        />
      </div>,
    );

    await expect
      .poll(() => getComputedStyle(slot("scroll-area-viewport")).overscrollBehaviorY)
      .toBe("none");

    await screen.rerender(
      <div className="flex h-75 flex-col">
        <DataTable columns={columnsOf(1)} data={[{ id: "0" }]} />
      </div>,
    );
    await expect
      .poll(() => getComputedStyle(slot("scroll-area-viewport")).overscrollBehaviorY)
      .toBe("auto");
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

describe("the DataTable rows under its sticky header", () => {
  interface Item {
    id: string;
    name: string;
  }

  function items(count: number): readonly Item[] {
    return Array.from({ length: count }, (_item, index) => ({
      id: String(index),
      name: `Row ${index}`,
    }));
  }

  async function renderRows(virtual: boolean, onRowClick = vi.fn<(id: string) => void>()) {
    await render(
      <div className="flex h-75 flex-col">
        <DataTable
          columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
          data={items(virtual ? 1000 : 30)}
          getRowId={(row) => row.id}
          onRowClick={(row) => {
            onRowClick(row.name);
          }}
          {...(virtual && { virtual: { rowHeight: 37 } })}
        />
      </div>,
    );
    const first = page.getByRole("row", { exact: true, name: "Row 0" });
    await expect.element(first).toBeVisible();
    elementOf(HTMLElement, first.element()).focus();

    return onRowClick;
  }

  /** How far the focused row's top sits below the header: never under it. */
  function belowHeader() {
    const head = elementOf(HTMLElement, document.querySelector("thead")).getBoundingClientRect();
    const row = elementOf(HTMLElement, document.activeElement).getBoundingClientRect();

    return row.top - head.bottom;
  }

  function focusedRow() {
    return elementOf(HTMLElement, document.activeElement).dataset["rowIndex"];
  }

  it("keeps a row focused from the keyboard below the header, going up from the end", async () => {
    expect.hasAssertions();

    await renderRows(false);
    await userEvent.keyboard("{End}");
    await expect.poll(focusedRow).toBe("29");

    for (const row of Array.from({ length: 9 }, (_row, index) => 28 - index)) {
      await userEvent.keyboard("{ArrowUp}");
      await expect.poll(focusedRow).toBe(String(row));
      expect(belowHeader()).toBeGreaterThanOrEqual(-0.5);
    }
  });

  it("keeps a row focused from the keyboard below the header, in a virtual table", async () => {
    expect.hasAssertions();

    await renderRows(true);
    expect(getComputedStyle(slot("scroll-area-viewport")).scrollPaddingTop).toBe(
      `${document.querySelector("thead")?.getBoundingClientRect().height}px`,
    );
    await userEvent.keyboard("{End}");
    await expect.poll(focusedRow).toBe("999");

    for (const row of Array.from({ length: 9 }, (_row, index) => 998 - index)) {
      await userEvent.keyboard("{ArrowUp}");
      await expect.poll(focusedRow).toBe(String(row));
      expect(belowHeader()).toBeGreaterThanOrEqual(-0.5);
    }

    await userEvent.keyboard("{Home}");
    await expect.poll(focusedRow).toBe("0");
    expect(belowHeader()).toBeGreaterThanOrEqual(-0.5);
  });

  it("opens a row once while Enter is held", async () => {
    expect.hasAssertions();

    const onRowClick = await renderRows(false);
    const row = elementOf(HTMLElement, document.activeElement);

    for (const repeat of [false, true, true])
      row.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", repeat }));

    expect(onRowClick).toHaveBeenCalledExactlyOnceWith("Row 0");
  });

  it("describes the row that takes the focus only", async () => {
    expect.hasAssertions();

    await renderRows(false);

    const described = document.querySelectorAll("tr[aria-describedby]");
    expect(described).toHaveLength(1);
    expect(elementOf(HTMLElement, described[0]).tabIndex).toBe(0);
  });
});

describe("the DataTable horizontal scroll", () => {
  it("knows again it scrolls once wide rows come back after none", async () => {
    expect.hasAssertions();

    function table(rows: number) {
      return (
        <div className="flex h-75 w-100 flex-col">
          <DataTable
            // Short headers, long cells: the rows alone make it wide.
            columns={Array.from({ length: 6 }, (_item, index) => ({
              cell: () => "A value long enough to widen its column",
              header: `C${index}`,
              id: `column-${index}`,
            }))}
            data={Array.from({ length: rows }, (_item, index) => ({ id: String(index) }))}
            empty="No results"
          />
        </div>
      );
    }

    const screen = await render(table(3));

    function overflows() {
      return hasOverflowX(slot("scroll-area-viewport"));
    }

    await expect.poll(overflows).toBe(true);

    await screen.rerender(table(0));
    await expect.poll(overflows).toBe(false);

    await screen.rerender(table(3));
    await expect.poll(overflows).toBe(true);
  });
});

async function renderSelectedRows(): Promise<void> {
  await render(
    <DataTable
      columns={[
        { accessorKey: "name", id: "name", title: "Name" },
        { cell: () => "Edit", header: () => "Actions", id: "actions", sticky: "end" },
      ]}
      data={[
        { id: "a", name: "Ada" },
        { id: "b", name: "Alan" },
      ]}
      getRowId={(row) => row.id}
      selection={{ onSelectedChange: vi.fn<() => void>(), selected: new Set(["a"]) }}
    />,
  );
}

describe("the DataTable selected rows", () => {
  it("shows a selected row in its own colors, at rest and hovered, the cell held at the end included", async () => {
    expect.hasAssertions();

    await renderSelectedRows();

    const selected = page.getByRole("row", { name: /Ada/u });
    const other = page.getByRole("row", { name: /Alan/u });
    await expect.element(selected).toHaveAttribute("data-state", "selected");
    const stickyCell = selected.getByRole("cell", { name: "Edit" }).element();

    // The pointer may rest where an earlier test left it, over a row: it leaves the table first.
    await userEvent.unhover(selected);
    await rowsSettled();
    const selectedColor = backgroundOf(selected.element());
    const stickyColor = backgroundOf(stickyCell);

    await other.hover();
    await rowsSettled();
    const hoverColor = backgroundOf(other.element());
    const selectedWhileOtherHovered = backgroundOf(selected.element());

    await selected.hover();
    await rowsSettled();
    const selectedHoverColor = backgroundOf(selected.element());
    const stickyHoverColor = backgroundOf(stickyCell);
    const colors = ["rgba(0, 0, 0, 0)", selectedColor, hoverColor, selectedHoverColor];

    const gaps = [
      lightness(hoverColor) - lightness(selectedColor),
      lightness(selectedColor) - lightness(selectedHoverColor),
    ];

    expect(colors).toStrictEqual([...new Set(colors)]);
    expect([stickyColor, selectedWhileOtherHovered, stickyHoverColor]).toStrictEqual([
      selectedColor,
      selectedColor,
      selectedHoverColor,
    ]);
    expect(Math.min(...gaps)).toBeGreaterThan(0.01);
  });
});

describe("the DataTable inside a card", () => {
  it("paints its header and the cell held at the end in the card's color, and lights a hovered row and that cell alike, in dark mode", async () => {
    expect.hasAssertions();

    await render(
      <div data-color-scheme="dark">
        <Card>
          <DataTable
            columns={[
              { accessorKey: "name", id: "name", title: "Name" },
              {
                cell: () => "Edit",
                header: () => "Actions",
                id: "actions",
                sticky: "end",
              },
            ]}
            data={[{ name: "Ada" }, { name: "Alan" }]}
          />
        </Card>
      </div>,
    );
    const row = page.getByRole("row", { name: /Ada/u });
    await expect.element(row).toBeVisible();
    const cell = row.getByRole("cell", { name: "Edit" }).element();

    const card = backgroundOf(slot("card"));

    // The pointer may rest where an earlier test left it, over a row: it leaves the table first.
    await userEvent.unhover(row);
    await rowsSettled();
    // At rest: the table, its header and its cell held at the end paint the card's color.
    expect(card).not.toBe(backgroundOf(document.body));
    expect([
      backgroundOf(slot("data-table")),
      backgroundOf(page.getByRole("columnheader").first().element()),
      backgroundOf(cell),
    ]).toStrictEqual([card, card, card]);

    await row.hover();
    await rowsSettled();
    const hovered = backgroundOf(row.element());
    expect([card, "rgba(0, 0, 0, 0)"]).not.toContain(hovered);
    expect(backgroundOf(cell)).toBe(hovered);
  });
});

describe("the DataTable with no row, in a large font", () => {
  it.each([{ direction: "ltr" as const }, { direction: "rtl" as const }])(
    "does not scroll sideways for its empty state, $direction",
    async ({ direction }) => {
      expect.hasAssertions();

      document.documentElement.style.fontSize = "120%";
      onTestFinished(() => {
        document.documentElement.style.fontSize = "";
      });
      await render(
        <div dir={direction} className="flex h-75 w-100 flex-col">
          <DataTable
            columns={[{ cell: () => "", header: "Name", id: "name" }]}
            data={[]}
            empty="Nothing matches the search, try another one"
          />
        </div>,
      );
      await expect.element(page.getByRole("cell").getByText(/Nothing matches/u)).toBeVisible();
      const viewport = slot("scroll-area-viewport");

      await expect.poll(() => viewport.scrollWidth - viewport.clientWidth).toBeLessThanOrEqual(0);
      expect(hasOverflowX(viewport)).toBe(false);
    },
  );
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

describe("the DataTable sized by the app", () => {
  it("keeps the app's style, and its own header height for the scroll", async () => {
    expect.hasAssertions();

    await render(
      <div className="flex h-100 flex-col">
        <DataTable
          style={{ height: "200px" }}
          columns={columnsOf(1)}
          data={Array.from({ length: 30 }, (_item, index) => ({ id: String(index) }))}
        />
      </div>,
    );
    await expect.element(page.getByRole("table")).toBeVisible();

    expect(slot("data-table").getBoundingClientRect().height).toBe(200);
    await expect
      .poll(() => getComputedStyle(slot("scroll-area-viewport")).scrollPaddingTop)
      .toBe(`${headerHeight()}px`);

    const scrollbar = elementOf(
      HTMLElement,
      document.querySelector("[data-slot=scroll-area-scrollbar][data-orientation=vertical]"),
    );

    expect(getComputedStyle(scrollbar).paddingTop).toBe(`${headerHeight()}px`);
  });
});

/** The table a test drives from outside, once it renders. */
interface Pager {
  goToPage: (page: number) => void;
}

function PagedScroll({
  onGoToPage,
}: {
  readonly onGoToPage: (goToPage: (page: number) => void) => void;
}) {
  const store = useMemoryDataTableStore<Paged>();

  const table = useDataTable({ defaultSorting: { column: "name", direction: "asc" }, store });

  useEffect(() => {
    onGoToPage(table.goToPage);
  });

  return (
    <div className="flex h-75 flex-col">
      <DataTable
        table={table}
        columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
        data={Array.from({ length: 30 }, (_item, index) => ({
          name: `Row ${table.page}.${index}`,
        }))}
      />
    </div>
  );
}

describe("the DataTable scroll on other rows", () => {
  it("shows no frame of the new rows at the old scroll", async () => {
    expect.hasAssertions();

    const api: Pager = { goToPage: vi.fn<(page: number) => void>() };

    await render(
      <PagedScroll
        onGoToPage={(goToPage) => {
          api.goToPage = goToPage;
        }}
      />,
    );
    const viewport = slot("scroll-area-viewport");
    await expect.element(page.getByText("Row 1.0", { exact: true })).toBeVisible();
    viewport.scrollTop = 300;
    await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0);
    // Read as soon as the new rows are in the page, before any later effect or frame.
    const seen: number[] = [];

    const observer = new MutationObserver(() => {
      seen.push(viewport.scrollTop);
    });

    observer.observe(elementOf(HTMLTableSectionElement, document.querySelector("tbody")), {
      characterData: true,
      childList: true,
      subtree: true,
    });
    onTestFinished(() => {
      observer.disconnect();
    });

    // Not from a click, whose effects React runs at once: from a fetch, a timer.
    setTimeout(() => {
      api.goToPage(2);
    }, nextTask);

    await expect.element(page.getByText("Row 2.0", { exact: true })).toBeVisible();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toBe(0);
  });
});

describe("the DataTable column groups", () => {
  function group(id: string, title: string) {
    return {
      columns: [
        { accessorKey: "a", id: `${id}-a`, title: `${title} A` },
        { accessorKey: "b", id: `${id}-b`, title: `${title} B` },
      ],
      id,
      title,
    };
  }

  function shadow(name: string) {
    return getComputedStyle(page.getByRole("columnheader", { exact: true, name }).element())
      .boxShadow;
  }

  // A side line: a horizontal offset of a pixel. The line under the header, a vertical one, is not.
  const startEdge = /\) 1px 0px 0px/u;
  const endEdge = /\) -1px 0px 0px/u;

  it.each([
    { groups: "two groups", titles: ["One", "Two"] },
    { groups: "a group alone", titles: ["One"] },
  ])("draws no side line beside $groups", async ({ titles }) => {
    expect.hasAssertions();

    await render(
      <DataTable
        columns={titles.map((title) => group(title.toLowerCase(), title))}
        data={[{ first: 1, second: 2 }]}
      />,
    );
    await expect.element(page.getByRole("table")).toBeVisible();

    for (const title of titles) {
      expect(shadow(title)).not.toMatch(startEdge);
      expect(shadow(title)).not.toMatch(endEdge);
    }
  });
});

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

describe("the DataTable hidden columns", () => {
  it("hides titled columns only: a URL cannot hide the actions", async () => {
    expect.hasAssertions();

    await render(
      <DataTable
        table={{
          hiddenColumns: ["actions"],
          openFilter: vi.fn<() => void>(),
          sortHeader: () => ({ onSort: vi.fn<() => void>(), sorted: undefined }),
          sorting: { column: "name", direction: "asc" },
        }}
        columns={[
          { accessorKey: "name", id: "name", title: "Name" },
          { cell: () => "Edit", header: () => "Actions", id: "actions" },
        ]}
        data={[{ name: "Ada" }]}
      />,
    );

    await expect.element(page.getByRole("cell", { name: "Edit" })).toBeVisible();
    await expect.element(page.getByRole("columnheader", { name: "Actions" })).toBeVisible();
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

describe("the DataTable rows and the middle button", () => {
  it("opens a row on a middle click, telling it so, but not from its own controls", async () => {
    expect.hasAssertions();

    const onRowClick = vi.fn<(name: string, event: { readonly type: string }) => void>();
    await render(
      <DataTable
        columns={[
          { accessorKey: "name", id: "name", title: "Name" },
          {
            cell: () => <button type="button">Edit</button>,
            header: () => "Actions",
            id: "actions",
          },
        ]}
        data={[{ name: "Ada" }]}
        onRowClick={(row, event) => {
          onRowClick(row.name, event);
        }}
      />,
    );

    function middle() {
      return new MouseEvent("auxclick", {
        bubbles: true,
        button: 1,
        cancelable: true,
      });
    }

    page.getByRole("cell", { name: "Ada" }).element().dispatchEvent(middle());
    expect(onRowClick).toHaveBeenCalledExactlyOnceWith(
      "Ada",
      expect.objectContaining({ button: 1, type: "auxclick" }),
    );

    page.getByRole("button", { name: "Edit" }).element().dispatchEvent(middle());
    expect(onRowClick).toHaveBeenCalledOnce();
  });
});

describe("the DataTable at phone width", () => {
  it("keeps a long search with no break inside the screen when nothing matches", async () => {
    expect.hasAssertions();

    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(375, 700);
    onTestFinished(async () => {
      await page.viewport(width, height);
    });
    const term = "x".repeat(120);
    await render(
      <div className="flex h-75 flex-col">
        <DataTable
          columns={columnsOf(2)}
          data={[]}
          empty={<DataTableEmptyState searchTerm={term} />}
        />
      </div>,
    );
    const message = page.getByRole("cell").getByText(`No results for “${term}”`);
    await expect.element(message).toBeVisible();

    const box = message.element().getBoundingClientRect();
    const frame = slot("scroll-area-viewport").getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(frame.left);
    expect(box.right).toBeLessThanOrEqual(frame.right);
    expect(box.right).toBeLessThanOrEqual(375);
  });

  it("does not count rows for assistive tech in a virtual table with none", async () => {
    expect.hasAssertions();

    await render(
      <div className="flex h-75 flex-col">
        <DataTable columns={columnsOf(1)} data={[]} virtual={{ rowHeight: 37 }} empty="Nothing" />
      </div>,
    );
    await expect.element(page.getByRole("table")).toBeVisible();

    expect(page.getByRole("table").element().hasAttribute("aria-rowcount")).toBe(false);
  });
});

describe("the DataTable rows and modifier keys", () => {
  it("leaves Alt and Ctrl with an arrow to the browser, ignores Shift, and goes to an end with Cmd", async () => {
    expect.hasAssertions();

    await render(
      <DataTable
        columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
        data={["Ada", "Alan", "Grace", "Linus"].map((name) => ({ name }))}
        onRowClick={vi.fn<() => void>()}
      />,
    );

    function row(name: string) {
      return page.getByRole("row", { name });
    }

    elementOf(HTMLElement, row("Alan").element()).focus();
    await expect.element(row("Alan")).toHaveFocus();

    function press(init: KeyboardEventInit) {
      const event = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      });

      document.activeElement?.dispatchEvent(event);

      return event;
    }

    expect(press({ altKey: true, key: "ArrowDown" }).defaultPrevented).toBe(false);
    expect(press({ ctrlKey: true, key: "ArrowDown" }).defaultPrevented).toBe(false);
    press({ key: "ArrowDown", shiftKey: true });
    await expect.element(row("Alan")).toHaveFocus();

    expect(press({ key: "ArrowDown", metaKey: true }).defaultPrevented).toBe(true);
    await expect.element(row("Linus")).toHaveFocus();
    press({ key: "ArrowUp", metaKey: true });
    await expect.element(row("Ada")).toHaveFocus();
  });
});

/** The text of a slot, which a test sets once it renders. */
interface Ticker {
  set: (text: string) => void;
}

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

// Checked by the compiler, never run: each `@ts-expect-error` fails the typecheck once its line compiles.
export function columnTyping(
  table: DataTableHeaders<"name", "role">,
): readonly (ReactElement | DataTableColumnFor<Person, People, "role">)[] {
  const columns: readonly DataTableColumnFor<Person, People, "role">[] = [
    {
      accessorKey: "name",
      filter: "search",
      id: "name",
      sortable: true,
      title: "Name",
    },
    { accessorKey: "role", filter: "role", id: "role", title: "Role" },
  ];

  const team: DataTableColumnFor<Person, People, "role"> = {
    // @ts-expect-error -- the table has no filter on the team.
    filter: "team",
    id: "team",
    title: "Team",
  };

  // @ts-expect-error -- the state does not sort by the role.
  const role: DataTableColumnFor<Person, People, "role"> = {
    id: "role",
    sortable: true,
    title: "Role",
  };

  const group: DataTableColumnFor<Person, People, "role"> = {
    columns: [
      // @ts-expect-error -- a column of a group sorts only by what the state sorts by.
      { id: "team", sortable: true, title: "Team" },
    ],
    id: "people",
    title: "People",
  };

  return [<DataTable key="table" table={table} columns={columns} data={[]} />, team, role, group];
}

export type { People, Person };
