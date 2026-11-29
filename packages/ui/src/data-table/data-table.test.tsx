import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { DataTable } from "@quack/ui/data-table";
import type { DataTableHeaders } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf, headerButton, slot } from "@quack/ui/testing/dom";
import { columnsOf, pastEdge, backgroundOf, rowsSettled } from "#/data-table/fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

function scrollbarPaddingEnd(): number {
  const scrollbar = elementOf(
    HTMLElement,
    document.querySelector("[data-orientation=horizontal][data-slot=scroll-area-scrollbar]"),
  );

  return Number(getComputedStyle(scrollbar).paddingInlineEnd.replace(/px$/u, ""));
}

const rowCount = 10_000;

/** The text size of a column's header: its button's, or its own when it has none. */
function headerSizeOf(name: string) {
  const header = page.getByRole("columnheader", { exact: true, name }).element();

  return getComputedStyle(header.querySelector("button") ?? header).fontSize;
}

/** The first number of a color, which for the tints of the rows is their lightness: in light mode they darken the row. */
function lightness(color: string) {
  return Number(color.replace(/^[^(]*\((?<value>[\d.]+).*$/u, "$<value>"));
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
