import type { ReactElement } from "react";
import { createAgent } from "@ui-sdk/react/agent";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { cleanup, render } from "vitest-browser-react";

import { DataTable, DataTableSelectionBar, useDataTableSelection } from "@quack/ui/data-table";
import type { DataTableColumn } from "@quack/ui/data-table";

vi.setConfig({ testTimeout: 15_000 });

interface Person {
  readonly id: string;
  readonly name: string;
  readonly locked?: boolean;
}

const people: readonly Person[] = [
  { id: "p-1", name: "Ada" },
  { id: "p-2", name: "Alan" },
  { id: "p-3", locked: true, name: "Grace" },
  { id: "p-4", name: "Linus" },
];

const columns: readonly DataTableColumn<Person>[] = [
  { accessorKey: "name", id: "name", title: "Name" },
];

function People(): ReactElement {
  const selection = useDataTableSelection<Person>({
    canSelect: (person) => person.locked !== true,
    rowLabel: (person) => `Select ${person.name}`,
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

type Entry = ReturnType<typeof agent.snapshot>[number];

function entry(label: string): Entry | undefined {
  return agent.snapshot().find((component) => component.label === label);
}

type Step = Parameters<typeof agent.act>[0]["steps"][number];

/** Runs the steps, and fails the test with the agent's reason when it could not. */
async function act(...steps: Step[]): Promise<void> {
  const result = await agent.act({ steps });
  expect(result.error?.message).toBeUndefined();
}

describe("the DataTable selection, for an agent", () => {
  it("names every control of the selection, and offers the rows that can be selected", async () => {
    expect.hasAssertions();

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

  it("selects a row, then the rows that can be, as the bar and the checkboxes show", async () => {
    expect.hasAssertions();

    await renderPeople();

    expect(entry("Selection of People")?.items).toContainEqual(
      expect.objectContaining({ value: "p-1" }),
    );

    await act({ action: "toggle", args: ["p-1"], ref: "Selection of People" });
    await expect.element(page.getByRole("checkbox", { name: "Select Ada" })).toBeChecked();
    await expect.element(page.getByRole("region", { name: "1 selected" })).toBeVisible();

    await act({ action: "selectAll", ref: "Selection of People" });
    await expect.element(page.getByRole("region", { name: "3 selected" })).toBeVisible();
    await expect.element(page.getByRole("checkbox", { name: "Select Grace" })).not.toBeChecked();
  });

  it("clears the rows selected, as the bar shows", async () => {
    expect.hasAssertions();

    await renderPeople();

    await act({ action: "selectAll", ref: "Selection of People" });
    await act({ action: "clear", ref: "Selection of People" });
    await expect.element(page.getByRole("region", { name: /selected/u })).not.toBeInTheDocument();
  });

  it("does not select a row that cannot be", async () => {
    expect.hasAssertions();

    await renderPeople();

    await act({ action: "toggle", args: ["p-3"], ref: "Selection of People" });
    await expect.element(page.getByRole("checkbox", { name: "Select Grace" })).not.toBeChecked();
    expect(page.getByRole("region", { name: /selected/u }).elements()).toHaveLength(0);
  });

  it("sets the box of a row to what it already is without toggling it", async () => {
    expect.hasAssertions();

    await renderPeople();
    await act({ action: "setChecked", args: [true], ref: "Select Ada" });
    await act({ action: "setChecked", args: [true], ref: "Select Ada" });

    await expect.element(page.getByRole("checkbox", { name: "Select Ada" })).toBeChecked();
    await expect.element(page.getByRole("region", { name: "1 selected" })).toBeVisible();
  });
});
