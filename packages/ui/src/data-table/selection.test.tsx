import { useState } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { DataTable, DataTableSelectionBar, useDataTableSelection } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf, slot } from "@quack/ui/testing/dom";
import { Harness } from "#/data-table/selection-fixtures.tsx";
import { people, columns, checkbox, selectAll, bar } from "#/data-table/selection-data.ts";
import type { Person } from "#/data-table/selection-data.ts";

vi.setConfig({ testTimeout: 15_000 });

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
