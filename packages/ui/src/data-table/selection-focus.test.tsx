import type { ReactElement } from "react";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  DataTable,
  DataTableSelectionBar,
  DataTableToolbar,
  useDataTable,
  useDataTableSelection,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import type { DataTableColumn } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf } from "@quack/ui/testing/dom";
import { Harness } from "#/data-table/selection-fixtures.tsx";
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
