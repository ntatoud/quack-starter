import { describe, expect, it, vi } from "vite-plus/test";
import type { Mock } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import { DataTable } from "@quack/ui/data-table";
import type { DataTableColumn, DataTableHeaders } from "@quack/ui/data-table";

import { render } from "vitest-browser-react";
import type { RenderResult } from "vitest-browser-react";
import { elementOf, headerButton } from "@quack/ui/testing/dom";

vi.setConfig({ testTimeout: 15_000 });

interface Row {
  readonly email: string;
  readonly tags: string;
  readonly amount: number;
}

const data: readonly Row[] = [{ amount: 3, email: "ada@example.com", tags: "vip" }];

// Only the email column is sorted.
function sortedOf(column: string, sorted: "asc" | "desc" | undefined): "asc" | "desc" | undefined {
  if (column === "email") return sorted;

  return undefined;
}

/** A table whose headers sort by `sorted`, and open their filter through `openFilter`. */
function headers({
  sorted,
  onSort = vi.fn<(column: string, direction: "asc" | "desc") => void>(),
  openFilter = vi.fn<(key: string) => void>(),
}: Readonly<{
  sorted: "asc" | "desc" | undefined;
  onSort?: (column: string, direction: "asc" | "desc") => void;
  openFilter?: (key: string) => void;
}>): DataTableHeaders {
  return {
    openFilter,
    sortHeader: (column) => ({
      onSort: (direction) => {
        onSort(column, direction);
      },
      sorted: sortedOf(column, sorted),
    }),
    sorting: { column: "email", direction: sorted ?? "asc" },
  };
}

async function renderTable(
  table: DataTableHeaders,
  columns: readonly DataTableColumn<Row>[],
): Promise<RenderResult> {
  return await render(
    <>
      <DataTable table={table} columns={columns} data={data} />
      <input id="filter" aria-label="Filter" />
    </>,
  );
}

const email: DataTableColumn<Row> = {
  accessorKey: "email",
  filter: "email",
  id: "email",
  sortable: true,
  title: "Email",
};

interface Rendered {
  readonly onSort: Mock<(column: string, direction: "asc" | "desc") => void>;
  readonly openFilter: Mock<(key: string) => void>;
  readonly trigger: Locator;
}

async function setup(): Promise<Rendered> {
  const onSort = vi.fn<(column: string, direction: "asc" | "desc") => void>();

  const openFilter = vi.fn<(key: string) => void>(() => {
    elementOf(HTMLInputElement, document.querySelector("#filter")).focus();
  });

  await renderTable(headers({ onSort, openFilter, sorted: "asc" }), [email]);

  return { onSort, openFilter, trigger: headerButton("Email") };
}

describe("the DataTable column header", () => {
  it("sorts the other way, and gives the focus back to the header", async () => {
    expect.hasAssertions();

    const { onSort, openFilter, trigger } = await setup();

    await trigger.click();
    await page.getByRole("menuitemradio", { name: "Descending" }).click();

    expect(onSort).toHaveBeenCalledWith("email", "desc");
    await expect.element(trigger).toHaveFocus();
    expect(openFilter).not.toHaveBeenCalled();
  });

  it("asks for the filter once the menu has closed, and leaves the focus to it", async () => {
    expect.hasAssertions();

    const { openFilter, trigger } = await setup();

    await trigger.click();
    await page.getByRole("menuitem", { name: "Filter" }).click();

    await expect.poll(() => openFilter).toHaveBeenCalledExactlyOnceWith("email");
    expect(page.getByRole("menu").elements()).toHaveLength(0);
    await expect.element(page.getByRole("textbox", { name: "Filter" })).toHaveFocus();
  });

  it("asks for no filter when the menu closes on Escape after a filter", async () => {
    expect.hasAssertions();

    const { openFilter, trigger } = await setup();
    await trigger.click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    await expect.poll(() => openFilter).toHaveBeenCalledOnce();

    await trigger.click();
    await userEvent.keyboard("{Escape}");

    await expect.element(trigger).toHaveFocus();
    expect(openFilter).toHaveBeenCalledOnce();
  });

  it("opens the filter at once from a column that does not sort, with no menu", async () => {
    expect.hasAssertions();

    const openFilter = vi.fn<(key: string) => void>();
    await renderTable(headers({ openFilter, sorted: undefined }), [
      { accessorKey: "tags", filter: "tags", id: "tags", title: "Tags" },
    ]);

    const button = headerButton("Tags");
    await expect.element(button).toHaveAccessibleDescription("Filter");
    await button.click();

    expect(openFilter).toHaveBeenCalledExactlyOnceWith("tags");
    expect(page.getByRole("menu").elements()).toHaveLength(0);
  });

  it("shows how a column sorts: up, down, or both ways while unsorted", async () => {
    expect.hasAssertions();

    const columns = [
      { accessorKey: "email", id: "email", sortable: true, title: "Email" },
    ] as const;

    const screen = await renderTable(headers({ sorted: undefined }), columns);

    function icon(): SVGElement {
      return elementOf(SVGElement, headerButton("Email").element().querySelector("svg"));
    }

    expect(icon()).toHaveClass("lucide-chevrons-up-down");
    await screen.rerender(
      <DataTable table={headers({ sorted: "asc" })} columns={columns} data={data} />,
    );
    expect(icon()).toHaveClass("lucide-arrow-up");
    await screen.rerender(
      <DataTable table={headers({ sorted: "desc" })} columns={columns} data={data} />,
    );
    expect(icon()).toHaveClass("lucide-arrow-down");
  });

  it("puts its icon before the title in a column set at the end", async () => {
    expect.hasAssertions();

    await renderTable(headers({ sorted: "asc" }), [
      { accessorKey: "tags", align: "end", filter: "tags", id: "tags", title: "Amount" },
      { accessorKey: "email", align: "end", id: "email", sortable: true, title: "Total" },
    ]);

    for (const name of ["Amount", "Total"]) {
      const html = headerButton(name).element().innerHTML;
      expect(html.indexOf("<svg")).toBeLessThan(html.indexOf(name));
      expect(html.indexOf("<svg")).toBeGreaterThanOrEqual(0);
    }
  });
});
