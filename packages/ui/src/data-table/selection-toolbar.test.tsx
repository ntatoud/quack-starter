import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  DataTable,
  DataTableSelectionBar,
  DataTableToolbar,
  selectFilter,
  useDataTable,
  useDataTableSelection,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import type { DataTableColumnFor } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf, headerButton } from "@quack/ui/testing/dom";
import {
  people,
  columns,
  checkbox,
  selectAll,
  bar,
  selectAdaThenClear,
} from "#/data-table/selection-data.ts";
import type { Person, Search } from "#/data-table/selection-data.ts";

vi.setConfig({ testTimeout: 15_000 });

function tableTop() {
  return page.getByRole("table").element().getBoundingClientRect().top;
}

function ToolbarHarness() {
  const store = useMemoryDataTableStore<Search>();

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    store,
  });

  const selection = useDataTableSelection<Person>({
    rowLabel: (person) => `Select ${person.name}`,
  });

  return (
    <>
      <DataTableToolbar
        table={table}
        search={{ "aria-label": "Search" }}
        selection={selection}
        selectionActions={<button type="button">Archive</button>}
      />
      <DataTable
        columns={columns}
        data={people}
        label="People"
        getRowId={(person) => person.id}
        selection={selection}
      />
    </>
  );
}

type Filtered = {
  readonly search?: string | undefined;
  readonly orderBy?: "name" | undefined;
  readonly status?: "active" | "invited" | undefined;
};

type Member = Person & { status: string };

const members: readonly Member[] = people.map((person) => ({
  ...person,
  status: "active",
}));

const memberColumns: readonly DataTableColumnFor<Member, Filtered>[] = [
  { accessorKey: "name", filter: "search", id: "name", title: "Name" },
  { accessorKey: "status", filter: "status", id: "status", title: "Status" },
];

const statusFilter = selectFilter({
  options: [
    { label: "Active", value: "active" },
    { label: "Invited", value: "invited" },
  ],
  title: "Status",
});

/** A toolbar crowded enough to wrap in a narrow page, over a table whose headers open its filters. */
function CrowdedHarness({ onArchive }: { onArchive?: () => void }) {
  const store = useMemoryDataTableStore<Filtered>();

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    filters: { status: statusFilter },
    store,
  });

  const selection = useDataTableSelection<Member>({
    rowLabel: (person) => `Select ${person.name}`,
  });

  function archive() {
    (onArchive ?? selection.clear)();
  }

  function pickTwo() {
    selection.onSelectedChange(new Set(["p-1", "p-2"]));
  }

  return (
    <div className="w-80">
      <input aria-label="Note" />
      <DataTableToolbar
        table={table}
        search={{ "aria-label": "Search" }}
        selection={selection}
        selectionActions={
          <button type="button" onClick={archive}>
            Archive
          </button>
        }
      >
        <button type="button">Export</button>
        <button type="button" onClick={pickTwo}>
          Pick two
        </button>
      </DataTableToolbar>
      <DataTable
        table={table}
        columns={memberColumns}
        data={members}
        label="People"
        getRowId={(person) => person.id}
        selection={selection}
      />
    </div>
  );
}

function controls() {
  return elementOf(
    HTMLElement,
    document.querySelector("[data-slot=data-table-toolbar]")?.lastElementChild,
  );
}

describe("the DataTableToolbar with a selection", () => {
  it("shows the selection in place of its controls while rows are selected, and the table stays put", async () => {
    expect.hasAssertions();

    await render(<ToolbarHarness />);
    const search = page.getByRole("searchbox", { name: "Search" });
    await expect.element(search).toBeVisible();
    const before = tableTop();

    await checkbox("Select Ada").click();

    await expect.element(bar(1)).toBeVisible();
    await expect.element(bar(1).getByRole("button", { name: "Archive" })).toBeVisible();
    await expect.element(search).not.toBeInTheDocument();
    expect(tableTop()).toBe(before);

    await bar(1).getByRole("button", { name: "Clear selection" }).click();
    await expect.element(search).toBeVisible();
    await expect.element(bar(1)).not.toBeInTheDocument();
    await expect.element(checkbox("Select Ada")).not.toBeChecked();
  });
});

describe("the DataTableToolbar with a selection, in a narrow page", () => {
  it("keeps the table in place though its controls wrap over several lines, and makes them inert", async () => {
    expect.hasAssertions();

    await render(<CrowdedHarness />);
    await expect.element(page.getByRole("searchbox", { name: "Search" })).toBeVisible();
    // Wrapped: taller than one line of controls.
    expect(controls().getBoundingClientRect().height).toBeGreaterThan(40);
    const before = tableTop();

    await checkbox("Select Ada").click();

    await expect.element(bar(1)).toBeVisible();
    expect(tableTop()).toBe(before);
    expect(controls().inert).toBe(true);
    expect(getComputedStyle(controls()).visibility).toBe("hidden");
  });

  it.each([
    { button: "Clear selection", through: "the Clear button" },
    { button: "Archive", through: "an action that clears it" },
  ])(
    "gives the focus to the search once the selection empties through $through",
    async ({ button }) => {
      expect.hasAssertions();

      await render(<CrowdedHarness />);
      await checkbox("Select Ada").click();

      await bar(1).getByRole("button", { name: button }).click();

      await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveFocus();
    },
  );

  it("leaves the focus where an action moved it", async () => {
    expect.hasAssertions();

    await render(
      <CrowdedHarness
        onArchive={() => {
          page.getByRole("textbox", { name: "Note" }).element().focus();
          elementOf(
            HTMLElement,
            page.getByRole("button", { name: "Clear selection" }).element(),
          ).click();
        }}
      />,
    );
    await checkbox("Select Ada").click();

    await bar(1).getByRole("button", { name: "Archive" }).click();

    await expect.element(bar(1)).not.toBeInTheDocument();
    await expect.element(page.getByRole("textbox", { name: "Note" })).toHaveFocus();
  });

  it("shows the controls again for a filter asked from a column header, its menu by its chip", async () => {
    expect.hasAssertions();

    await render(<CrowdedHarness />);
    await checkbox("Select Ada").click();
    await expect.element(bar(1)).toBeVisible();

    await headerButton("Status").click();

    const option = page.getByRole("menuitemradio", { name: "Active" });
    await expect.element(option).toBeVisible();
    expect(controls().inert).toBe(false);

    const trigger = page
      .getByRole("group", { name: "Status filter" })
      .getByRole("button")
      .first()
      .element()
      .getBoundingClientRect();

    const menu = page.getByRole("menu").element().getBoundingClientRect();
    expect(Math.abs(menu.top - trigger.bottom)).toBeLessThan(16);
    expect(Math.abs(menu.left - trigger.left)).toBeLessThan(16);
    // The selection stays.
    await expect.element(checkbox("Select Ada")).toBeChecked();
  });

  it("focuses the search once shown again, for a column header that filters by it", async () => {
    expect.hasAssertions();

    await render(<CrowdedHarness />);
    await checkbox("Select Ada").click();
    await expect.element(bar(1)).toBeVisible();

    await headerButton("Name").click();

    await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveFocus();
  });
});

describe("the DataTableSelectionBar alone", () => {
  function Alone({ withTarget = false }: { withTarget?: boolean }) {
    const selection = useDataTableSelection<Person>({
      rowLabel: (person) => `Select ${person.name}`,
    });

    return (
      <>
        <button type="button">Target</button>
        <DataTableSelectionBar
          count={selection.count}
          onClear={() => {
            selection.clear();
          }}
          {...(withTarget && {
            focusOnEmpty: () =>
              elementOf(HTMLElement, page.getByRole("button", { name: "Target" }).element()),
          })}
        />
        <DataTable
          columns={columns}
          data={people}
          label="People"
          getRowId={(person) => person.id}
          selection={selection}
        />
      </>
    );
  }

  it("gives the focus to the header checkbox of the table once cleared", async () => {
    expect.hasAssertions();

    await render(<Alone />);

    await selectAdaThenClear();

    await expect.element(selectAll()).toHaveFocus();
  });

  it("sits at the end of a column of the page", async () => {
    expect.hasAssertions();

    await render(<Alone />);
    await checkbox("Select Ada").click();

    await expect.element(bar(1)).toBeVisible();
    expect(getComputedStyle(bar(1).element()).alignSelf).toMatch(/^(?:flex|flow)-end$/u);
  });

  it("gives the focus where focusOnEmpty says", async () => {
    expect.hasAssertions();

    await render(<Alone withTarget />);

    await selectAdaThenClear();

    await expect.element(page.getByRole("button", { name: "Target" })).toHaveFocus();
  });
});

describe("the DataTableToolbar with a selection, shown again for a filter", () => {
  async function reveal() {
    await render(<CrowdedHarness />);
    await checkbox("Select Ada").click();
    await headerButton("Status").click();
    await expect.element(page.getByRole("menuitemradio", { name: "Active" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(bar(1)).not.toBeInTheDocument();
  }

  it("shows the bar again once another row is ticked, and once it is unticked", async () => {
    expect.hasAssertions();

    await reveal();

    await checkbox("Select Alan").click();
    await expect.element(bar(2)).toBeVisible();
    await checkbox("Select Alan").click();
    await expect.element(bar(1)).toBeVisible();
  });

  it("shows the bar again once the row is unticked and another ticked", async () => {
    expect.hasAssertions();

    await reveal();

    await checkbox("Select Ada").click();
    await checkbox("Select Alan").click();

    await expect.element(bar(1)).toBeVisible();
  });

  it("gives the focus to the bar when an action of the toolbar selects rows", async () => {
    expect.hasAssertions();

    await render(<CrowdedHarness />);

    await page.getByRole("button", { name: "Pick two" }).click();

    await expect.element(bar(2)).toBeVisible();
    await expect.element(bar(2).getByRole("button", { name: "Archive" })).toHaveFocus();
  });
});

describe("the DataTableToolbar with a selection, wrapped over three lines", () => {
  it("keeps the bar one line high, at the top of the cell, and the table in place", async () => {
    expect.hasAssertions();

    await render(
      <div className="w-60">
        <CrowdedHarness />
      </div>,
    );
    await expect.element(page.getByRole("searchbox", { name: "Search" })).toBeVisible();
    expect(controls().getBoundingClientRect().height).toBeGreaterThan(90);
    const before = tableTop();

    await checkbox("Select Ada").click();

    await expect.element(bar(1)).toBeVisible();
    const { height } = bar(1).element().getBoundingClientRect();
    expect(height).toBeGreaterThanOrEqual(28);
    expect(height).toBeLessThanOrEqual(44);
    expect(tableTop()).toBe(before);
    // At the bottom of the cell, right above the rows it acts on.
    expect(
      Math.abs(
        bar(1).element().getBoundingClientRect().bottom - controls().getBoundingClientRect().bottom,
      ),
    ).toBeLessThan(1);
  });
});
