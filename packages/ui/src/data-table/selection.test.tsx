import { useState } from "react";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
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
import type { DataTableColumn, DataTableColumnFor } from "@quack/ui/data-table";

import { render } from "vitest-browser-react";
import { elementOf, headerButton, slot } from "@quack/ui/testing/dom";

vi.setConfig({ testTimeout: 15_000 });

interface Person {
  id: string;
  name: string;
  locked?: boolean;
}

const people: readonly Person[] = [
  { id: "p-1", name: "Ada" },
  { id: "p-2", name: "Alan" },
  { id: "p-3", locked: true, name: "Grace" },
  { id: "p-4", name: "Linus" },
  { id: "p-5", name: "Ken" },
];

const columns: readonly DataTableColumn<Person>[] = [
  { accessorKey: "name", id: "name", title: "Name" },
];

interface HarnessProps {
  rows?: readonly Person[];
  initial?: readonly string[];
  onRowClick?: (id: string) => void;
  onAction?: (ids: readonly string[]) => void;
}

function Harness({ rows = people, initial, onRowClick, onAction }: HarnessProps) {
  const selection = useDataTableSelection<Person>({
    canSelect: (person) => person.locked !== true,
    rowLabel: (person) => `Select ${person.name}`,
    ...(initial !== undefined && { initial }),
  });

  const [shown, setShown] = useState(rows);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setShown(rows.slice(3));
        }}
      >
        Next page
      </button>
      <DataTableSelectionBar
        count={selection.count}
        onClear={() => {
          selection.clear();
        }}
      >
        <button type="button" onClick={() => onAction?.(selection.ids)}>
          Archive
        </button>
      </DataTableSelectionBar>
      <DataTable
        columns={columns}
        data={shown}
        label="People"
        getRowId={(person) => person.id}
        selection={selection}
        {...(onRowClick && {
          onRowClick: (person: Person) => {
            onRowClick(person.id);
          },
        })}
      />
    </>
  );
}

/** The columns of `Editable`: the name, and an Edit button. */
function editableColumns(onEdit: () => void): readonly DataTableColumn<Person>[] {
  return [
    ...columns,
    {
      cell: () => (
        <button type="button" onClick={onEdit}>
          Edit
        </button>
      ),
      id: "edit",
    },
  ];
}

/** One row with an Edit button in a cell. */
function Editable({ columns: shown }: { columns: readonly DataTableColumn<Person>[] }) {
  const selection = useDataTableSelection<Person>({
    rowLabel: (person) => `Select ${person.name}`,
  });

  return (
    <DataTable
      columns={shown}
      data={people.slice(0, 1)}
      getRowId={(person) => person.id}
      selection={selection}
      onRowClick={vi.fn<() => void>()}
    />
  );
}

function checkbox(name: string) {
  return page.getByRole("checkbox", { name });
}

function selectAll() {
  return checkbox("Select all rows shown");
}

function tableTop() {
  return page.getByRole("table").element().getBoundingClientRect().top;
}

/** The bar, shown while rows are selected, named by how many. */
function bar(count: number) {
  return page.getByRole("region", { name: `${count} selected` });
}

/** Ticks Ada, then clears the selection from the bar. */
async function selectAdaThenClear() {
  await checkbox("Select Ada").click();
  await bar(1).getByRole("button", { name: "Clear selection" }).click();
}

describe("the DataTable selection", () => {
  it("selects rows one by one, and shows how many with the actions", async () => {
    expect.hasAssertions();

    const onAction = vi.fn<(ids: readonly string[]) => void>();
    await render(<Harness onAction={onAction} />);

    await expect.element(page.getByRole("region", { name: /selected/u })).not.toBeInTheDocument();

    for (const name of ["Select Ada", "Select Linus"]) await checkbox(name).click();

    await expect.element(checkbox("Select Ada")).toBeChecked();
    await expect.element(bar(2)).toBeVisible();
    await expect
      .element(page.getByRole("row", { name: /Ada/u }))
      .toHaveAttribute("data-state", "selected");

    await page.getByRole("button", { name: "Archive" }).click();
    expect(onAction).toHaveBeenCalledWith(["p-1", "p-4"]);
  });

  it("announces the count from the first row ticked, in a status there before it", async () => {
    expect.hasAssertions();

    await render(<Harness />);
    const status = elementOf(HTMLElement, slot("data-table-selection-bar").previousElementSibling);
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toBe("");

    await checkbox("Select Ada").click();

    await expect.element(status).toHaveTextContent("1 selected");
    // The count the bar shows is not read twice.
    expect(bar(1).getByText("1 selected").element().getAttribute("aria-hidden")).toBe("true");
  });

  it("selects every row that can be, then clears them, from the header", async () => {
    expect.hasAssertions();

    await render(<Harness />);

    await checkbox("Select Ada").click();
    await expect.element(selectAll()).toHaveAttribute("aria-checked", "mixed");

    await selectAll().click();
    await expect.element(selectAll()).toBeChecked();
    await expect.element(bar(4)).toBeVisible();
    await expect.element(checkbox("Select Grace")).not.toBeChecked();
    await expect.element(checkbox("Select Grace")).toBeDisabled();

    await selectAll().click();
    await expect.element(selectAll()).not.toBeChecked();
    await expect.element(checkbox("Select Ada")).not.toBeChecked();
  });

  it("selects the rows between two with Shift, skipping those that cannot be", async () => {
    expect.hasAssertions();

    await render(<Harness />);

    await checkbox("Select Ada").click();
    await userEvent.keyboard("{Shift>}");
    await checkbox("Select Ken").click();
    await userEvent.keyboard("{/Shift}");

    await expect.element(bar(4)).toBeVisible();
    await expect.element(checkbox("Select Linus")).toBeChecked();
    await expect.element(checkbox("Select Grace")).not.toBeChecked();
  });

  it("keeps the selection of a page while another one shows, and clears it on demand", async () => {
    expect.hasAssertions();

    await render(<Harness />);

    await checkbox("Select Ada").click();
    await page.getByRole("button", { name: "Next page" }).click();
    await checkbox("Select Ken").click();

    await expect.element(bar(2)).toBeVisible();
    // The header counts the rows shown only.
    await expect.element(selectAll()).toHaveAttribute("aria-checked", "mixed");

    await page.getByRole("button", { name: "Clear selection" }).click();
    await expect.element(checkbox("Select Ken")).not.toBeChecked();
    await expect.element(page.getByRole("region", { name: /selected/u })).not.toBeInTheDocument();
  });

  it("does not open a row when its checkbox, or the cell around it, is clicked", async () => {
    expect.hasAssertions();

    const onRowClick = vi.fn<(id: string) => void>();
    await render(<Harness onRowClick={onRowClick} />);

    await checkbox("Select Ada").click();
    elementOf(HTMLTableCellElement, checkbox("Select Ada").element().closest("td")).click();
    expect(onRowClick).not.toHaveBeenCalled();

    await page.getByRole("cell", { exact: true, name: "Alan" }).click();
    expect(onRowClick).toHaveBeenCalledWith("p-2");
    await expect.element(checkbox("Select Alan")).not.toBeChecked();
  });
});

function FilteredHarness({ mode }: { mode: "matching" | "resetOn" }) {
  const [onlyA, setOnlyA] = useState(false);
  const shown = onlyA ? people.filter((person) => person.name.startsWith("A")) : people;

  const selection = useDataTableSelection<Person>({
    rowLabel: (person) => `Select ${person.name}`,
    ...(mode === "matching" ? { matching: shown.map((person) => person.id) } : { resetOn: onlyA }),
  });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOnlyA((value) => !value);
        }}
      >
        Toggle the filter
      </button>
      <DataTableSelectionBar
        count={selection.count}
        onClear={() => {
          selection.clear();
        }}
      />
      <DataTable
        columns={columns}
        data={shown}
        label="People"
        getRowId={(person) => person.id}
        selection={selection}
      />
    </>
  );
}

describe("the DataTable selection under a filter", () => {
  it("narrows the selection to the rows the filter keeps, for good", async () => {
    expect.hasAssertions();

    await render(<FilteredHarness mode="matching" />);

    await checkbox("Select Ada").click();
    await checkbox("Select Linus").click();
    await expect.element(bar(2)).toBeVisible();

    await page.getByRole("button", { name: "Toggle the filter" }).click();
    await expect.element(bar(1)).toBeVisible();

    await page.getByRole("button", { name: "Toggle the filter" }).click();
    await expect.element(bar(1)).toBeVisible();
    await expect.element(checkbox("Select Linus")).not.toBeChecked();
  });

  it("clears the selection when the filter changes, given resetOn", async () => {
    expect.hasAssertions();

    await render(<FilteredHarness mode="resetOn" />);

    await checkbox("Select Ada").click();
    await page.getByRole("button", { name: "Toggle the filter" }).click();

    await expect.element(page.getByRole("region", { name: /selected/u })).not.toBeInTheDocument();
    await expect.element(checkbox("Select Ada")).not.toBeChecked();
  });
});

type Search = {
  readonly search?: string | undefined;
  readonly orderBy?: "name" | undefined;
};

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

/** Pressing it does not take the focus: it clears the selection from outside the table. */
function forgetButton(onForget: () => void): ReactElement {
  return (
    <button
      type="button"
      tabIndex={-1}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={onForget}
    >
      Forget
    </button>
  );
}

describe("the DataTableSelectionBar, where the focus goes once it empties", () => {
  function Nested({ toolbar = false }: { toolbar?: boolean }) {
    const store = useMemoryDataTableStore<Search>();

    const table = useDataTable({
      defaultSorting: { column: "name", direction: "asc" },
      store,
    });

    const selection = useDataTableSelection<Person>({
      rowLabel: (person) => `Select ${person.name}`,
    });

    function archiveBar(): ReactElement {
      return (
        <DataTableSelectionBar
          count={selection.count}
          onClear={() => {
            selection.clear();
          }}
        >
          <button type="button">Archive</button>
        </DataTableSelectionBar>
      );
    }

    return (
      <div>
        <p>Some text</p>
        {forgetButton(() => {
          selection.clear();
        })}
        {toolbar ? (
          // No search, no filter, no action: nothing in the toolbar to take the focus.
          <DataTableToolbar table={table} selection={selection} />
        ) : (
          <div>
            <div>{archiveBar()}</div>
          </div>
        )}
        <DataTable
          columns={columns}
          data={people}
          label="People"
          getRowId={(person) => person.id}
          selection={selection}
        />
      </div>
    );
  }

  it("finds the table around the bar, however deep the bar sits", async () => {
    expect.hasAssertions();

    await render(<Nested />);

    await selectAdaThenClear();

    await expect.element(selectAll()).toHaveFocus();
  });

  it("gives it to the table from a toolbar with nothing to focus", async () => {
    expect.hasAssertions();

    await render(<Nested toolbar />);

    await selectAdaThenClear();

    await expect.element(selectAll()).toHaveFocus();
  });

  it("leaves it alone once the user clicked elsewhere on the page", async () => {
    expect.hasAssertions();

    await render(<Nested />);
    await checkbox("Select Ada").click();
    await bar(1).getByRole("button", { name: "Archive" }).click();
    await page.getByText("Some text").click();
    expect(document.activeElement).toBe(document.body);

    await page.getByText("Forget").click();

    await expect.element(bar(1)).not.toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("the DataTable selection from the keyboard", () => {
  it("selects the rows between two with Shift + Space", async () => {
    expect.hasAssertions();

    await render(<Harness />);
    elementOf(HTMLElement, checkbox("Select Ada").element()).focus();
    await userEvent.keyboard(" ");
    await expect.element(checkbox("Select Ada")).toBeChecked();

    elementOf(HTMLElement, checkbox("Select Ken").element()).focus();
    await userEvent.keyboard("{Shift>} {/Shift}");

    await expect.element(bar(4)).toBeVisible();
    await expect.element(checkbox("Select Linus")).toBeChecked();
    await expect.element(checkbox("Select Grace")).not.toBeChecked();
  });
});

describe("the DataTable selection, columns rebuilt on every render", () => {
  function Rebuilt() {
    const selection = useDataTableSelection<Person>({
      rowLabel: (person) => `Select ${person.name}`,
    });

    return (
      <DataTable
        // A new array, and new columns, on every render.
        columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
        data={people}
        label="People"
        getRowId={(person) => person.id}
        selection={selection}
      />
    );
  }

  it("keeps the checkbox ticked with Space, and its focus", async () => {
    expect.hasAssertions();

    await render(<Rebuilt />);
    const ada = checkbox("Select Ada");
    const node = elementOf(HTMLElement, ada.element());
    node.focus();

    await userEvent.keyboard(" ");

    await expect.element(ada).toBeChecked();
    expect(ada.element()).toBe(node);
    await expect.element(ada).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect.element(ada).not.toBeChecked();
    expect(ada.element()).toBe(node);
  });
});

describe("the DataTable selection, virtual", () => {
  it("names its header checkbox for every row, not those shown", async () => {
    expect.hasAssertions();

    function Virtual() {
      const selection = useDataTableSelection<Person>();

      return (
        <div className="flex h-75 flex-col">
          <DataTable
            columns={columns}
            data={people}
            getRowId={(person) => person.id}
            selection={selection}
            virtual={{ rowHeight: 37 }}
          />
        </div>
      );
    }

    await render(<Virtual />);

    await expect
      .element(page.getByRole("checkbox", { exact: true, name: "Select all rows" }))
      .toBeVisible();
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

describe("the DataTable selection from a focused row", () => {
  function row(name: string) {
    return page.getByRole("row", { name: new RegExp(name, "u") });
  }

  async function focusRow(name: string) {
    elementOf(HTMLElement, row(name).element()).focus();
    await expect.element(row(name)).toHaveFocus();
  }

  it("selects the focused row with Space, and the rows from the last one with Shift + Space", async () => {
    expect.hasAssertions();

    await render(<Harness onRowClick={vi.fn<() => void>()} />);
    await focusRow("Ada");

    await userEvent.keyboard(" ");
    await expect.element(checkbox("Select Ada")).toBeChecked();
    await expect.element(row("Ada")).toHaveFocus();

    await focusRow("Ken");
    await userEvent.keyboard("{Shift>} {/Shift}");

    await expect.element(bar(4)).toBeVisible();
    await expect.element(checkbox("Select Linus")).toBeChecked();
    await expect.element(checkbox("Select Grace")).not.toBeChecked();

    await userEvent.keyboard(" ");
    await expect.element(bar(3)).toBeVisible();
    await expect.element(checkbox("Select Ken")).not.toBeChecked();
  });

  it("leaves a row that cannot be selected, and a held Space, alone", async () => {
    expect.hasAssertions();

    await render(<Harness onRowClick={vi.fn<() => void>()} />);
    await focusRow("Grace");

    await userEvent.keyboard(" ");
    await expect.element(checkbox("Select Grace")).not.toBeChecked();

    await focusRow("Ada");

    const presses = [false, true, true].map((repeat) => {
      const press = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: " ",
        repeat,
      });

      row("Ada").element().dispatchEvent(press);

      return press;
    });

    await expect.element(bar(1)).toBeVisible();
    await expect.element(checkbox("Select Ada")).toBeChecked();
    // Held, Space still keeps the page from scrolling.
    expect(presses.map((press) => press.defaultPrevented)).toStrictEqual([true, true, true]);
  });

  it("clears the rows from the last one pressed to a selected one with Shift + Space", async () => {
    expect.hasAssertions();

    await render(
      <Harness initial={["p-1", "p-2", "p-4", "p-5"]} onRowClick={vi.fn<() => void>()} />,
    );
    await focusRow("Alan");

    await userEvent.keyboard(" ");
    await expect.element(bar(3)).toBeVisible();
    await focusRow("Ken");
    await userEvent.keyboard("{Shift>} {/Shift}");

    await expect.element(bar(1)).toBeVisible();
    await expect.element(checkbox("Select Ada")).toBeChecked();
  });

  it("selects with the same keys in right-to-left text", async () => {
    expect.hasAssertions();

    document.documentElement.dir = "rtl";
    onTestFinished(() => {
      document.documentElement.removeAttribute("dir");
    });
    await render(<Harness onRowClick={vi.fn<() => void>()} />);

    await focusRow("Ada");
    await userEvent.keyboard(" ");
    await focusRow("Ken");
    await userEvent.keyboard("{Shift>} {/Shift}");

    await expect.element(bar(4)).toBeVisible();
  });

  it("leaves Space with Alt, Ctrl or Cmd to the browser", async () => {
    expect.hasAssertions();

    await render(<Harness onRowClick={vi.fn<() => void>()} />);
    await focusRow("Ada");
    const element = row("Ada").element();

    for (const modifier of ["altKey", "ctrlKey", "metaKey"] as const) {
      const press = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: " ",
        [modifier]: true,
      });

      element.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(false);
    }

    await expect.element(checkbox("Select Ada")).not.toBeChecked();
  });

  it("leaves Space on a control inside the row to the control", async () => {
    expect.hasAssertions();

    const onEdit = vi.fn<() => void>();
    await render(<Editable columns={editableColumns(onEdit)} />);
    elementOf(HTMLButtonElement, page.getByRole("button", { name: "Edit" }).element()).focus();
    await userEvent.keyboard(" ");

    expect(onEdit).toHaveBeenCalledOnce();
    await expect.element(checkbox("Select Ada")).not.toBeChecked();
  });

  it("tells assistive tech Space selects a row", async () => {
    expect.hasAssertions();

    await render(<Harness onRowClick={vi.fn<() => void>()} />);

    await expect
      .element(row("Ada"))
      .toHaveAccessibleDescription(
        "Enter opens a row, Space selects it; the arrow keys move between rows.",
      );
  });
});

describe("the DataTable selection the app holds", () => {
  it("shows the selection the app passes, and keeps showing it while the app does not take a change", async () => {
    expect.hasAssertions();

    const onSelectedChange = vi.fn<(selected: ReadonlySet<string>) => void>();

    await render(
      <DataTable
        columns={columns}
        data={people}
        getRowId={(person) => person.id}
        selection={{ onSelectedChange, selected: new Set(["p-1"]) }}
      />,
    );
    await expect.element(page.getByRole("checkbox").nth(1)).toBeChecked();

    await page.getByRole("checkbox").nth(2).click();

    expect(onSelectedChange).toHaveBeenCalledExactlyOnceWith(new Set(["p-1", "p-2"]));
    await expect.element(page.getByRole("checkbox").nth(1)).toBeChecked();
    await expect.element(page.getByRole("checkbox").nth(2)).not.toBeChecked();
  });

  it("renders the selection and its bar on the server", () => {
    expect.hasAssertions();

    const selection = { onSelectedChange: vi.fn<() => void>(), selected: new Set(["p-1"]) };

    const html = renderToString(
      <>
        <DataTableSelectionBar count={1} onClear={vi.fn<() => void>()} />
        <DataTable
          columns={columns}
          data={people}
          getRowId={(person) => person.id}
          selection={selection}
        />
      </>,
    );

    expect(html).toContain('data-state="selected"');
    expect(html).toContain("1 selected");
  });
});
