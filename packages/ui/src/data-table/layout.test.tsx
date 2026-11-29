import { useEffect } from "react";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { Card } from "@quack/ui/components/card";
import {
  DataTable,
  DataTableEmptyState,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf, slot } from "@quack/ui/testing/dom";
import {
  columnsOf,
  pastEdge,
  headerHeight,
  backgroundOf,
  rowsSettled,
} from "#/data-table/fixtures.tsx";
import type { Paged } from "#/data-table/fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

const nextTask = 0;

/** The root of the scroll area says whether the content reaches past an edge, and which one the view is at. */
function hasOverflowX(viewport: HTMLElement) {
  return Object.hasOwn(elementOf(HTMLElement, viewport.parentElement).dataset, "overflowX");
}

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
