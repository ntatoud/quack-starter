import { createAgent } from "@ui-sdk/react/agent";
import { describe, expect, it, onTestFinished } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { cleanup, render } from "vitest-browser-react";

import { DataTable, DataTableSelectionBar, useDataTableSelection } from "@quack/ui/data-table";
import type { DataTableColumn } from "@quack/ui/data-table";

interface Person {
  id: string;
  name: string;
  locked?: boolean;
}

const people: readonly Person[] = [
  { id: "p-1", name: "Ada" },
  { id: "p-2", name: "Alan" },
  { id: "p-3", name: "Grace", locked: true },
  { id: "p-4", name: "Linus" },
];

const columns: readonly DataTableColumn<Person>[] = [
  { id: "name", accessorKey: "name", title: "Name" },
];

function People() {
  const selection = useDataTableSelection<Person>({
    rowLabel: (person) => `Select ${person.name}`,
    canSelect: (person) => person.locked !== true,
  });

  return (
    <>
      <DataTableSelectionBar
        count={selection.count}
        onClear={() => {
          selection.clear();
        }}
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

// One bridge for the file: it has no `destroy`, and remembers the components of earlier tests as off the page.
const agent = createAgent();

async function renderPeople(): Promise<void> {
  onTestFinished(cleanup);
  await render(<People />);
}

const entry = (label: string) => agent.snapshot().find((component) => component.label === label);

type Step = Parameters<typeof agent.act>[0]["steps"][number];

/** Runs the steps, and fails the test with the agent's reason when it could not. */
const act = async (...steps: Step[]) => {
  const result = await agent.act({ steps });
  expect(result.error?.message).toBeUndefined();
};

describe("the DataTable selection, for an agent", () => {
  it("names every control of the selection, and offers the rows that can be selected", async () => {
    await renderPeople();

    const components = agent
      .snapshot()
      .filter((component) =>
        [component.offPage !== true, component.component !== "more"].every(Boolean),
      );

    for (const component of components) expect(component.label).toMatch(/\S/u);

    const labels = components.map((component) => component.label);

    for (const label of ["Selection of People", "Select Ada", "Select all rows shown"])
      expect(labels).toContain(label);

    const table = entry("Selection of People");
    expect(table?.actions).toStrictEqual(expect.arrayContaining(["toggle", "selectAll", "clear"]));
    expect(JSON.stringify(table)).toContain("Select Linus");
    expect(JSON.stringify(table)).not.toContain("Select Grace");
  });

  it("selects a row, the rows that can be, then clears them, as the bar and the checkboxes show", async () => {
    await renderPeople();

    expect(entry("Selection of People")?.items).toContainEqual(
      expect.objectContaining({ value: "p-1" }),
    );

    await act({ ref: "Selection of People", action: "toggle", args: ["p-1"] });
    await expect.element(page.getByRole("checkbox", { name: "Select Ada" })).toBeChecked();
    await expect.element(page.getByRole("region", { name: "1 selected" })).toBeVisible();

    await act({ ref: "Selection of People", action: "selectAll" });
    await expect.element(page.getByRole("region", { name: "3 selected" })).toBeVisible();
    await expect.element(page.getByRole("checkbox", { name: "Select Grace" })).not.toBeChecked();

    await act({ ref: "Selection of People", action: "clear" });
    await expect.element(page.getByRole("region", { name: /selected/u })).not.toBeInTheDocument();
  });

  it("does not select a row that cannot be", async () => {
    await renderPeople();

    await act({ ref: "Selection of People", action: "toggle", args: ["p-3"] });
    await expect.element(page.getByRole("checkbox", { name: "Select Grace" })).not.toBeChecked();
    expect(page.getByRole("region", { name: /selected/u }).elements()).toHaveLength(0);
  });

  it("sets the box of a row to what it already is without toggling it", async () => {
    await renderPeople();
    await act({ ref: "Select Ada", action: "setChecked", args: [true] });
    await act({ ref: "Select Ada", action: "setChecked", args: [true] });

    await expect.element(page.getByRole("checkbox", { name: "Select Ada" })).toBeChecked();
    await expect.element(page.getByRole("region", { name: "1 selected" })).toBeVisible();
  });
});
