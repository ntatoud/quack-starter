import { useRef, useState } from "react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import { DataTable, DataTableColumnVisibility, useDataTable } from "@quack/ui/data-table";
import type { DataTableColumnFor } from "@quack/ui/data-table";

import { render } from "vitest-browser-react";
import { checkboxBox } from "@quack/ui/testing/dom";

vi.setConfig({ testTimeout: 15_000 });

interface Product {
  readonly name: string;
  readonly net: number;
  readonly gross: number;
}

type State = {
  readonly page?: number | undefined;
  readonly orderBy?: "name" | "net" | undefined;
  readonly dir?: "asc" | "desc" | undefined;
  readonly hidden?: readonly string[] | undefined;
};

const columns: readonly DataTableColumnFor<Product, State>[] = [
  { accessorKey: "name", id: "name", sortable: true, title: "Name" },
  {
    columns: [
      { accessorKey: "net", id: "net", sortable: true, title: "Excl. VAT" },
      { accessorKey: "gross", id: "gross", title: "Incl. VAT" },
    ],
    id: "prices",
    title: "Price",
  },
];

const secondPage: State = { page: 2 };

function Products({
  initial = secondPage,
  held = false,
}: Readonly<{
  initial?: State;
  /** A slow store: the changes wait for "Land the changes". */
  held?: boolean;
}>): ReactElement {
  const [state, setState] = useState<State>(initial);
  const waiting = useRef<((state: State) => State)[]>([]);

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    store: {
      state,
      update: (next) => {
        if (held) waiting.current.push(next);
        else setState(next);
      },
    },
  });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          for (const next of waiting.current.splice(0)) {
            setState(next);
          }
        }}
      >
        Land the changes
      </button>
      <DataTableColumnVisibility table={table} columns={columns} />
      <output aria-label="State">
        {JSON.stringify(table.state, Object.keys(table.state).toSorted())}
      </output>
      <DataTable table={table} columns={columns} data={[{ gross: 120, name: "Desk", net: 100 }]} />
    </>
  );
}

function header(name: string): Locator {
  return page.getByRole("columnheader", { exact: true, name });
}

function toggle(name: string): Locator {
  return page.getByRole("menuitemcheckbox", { exact: true, name });
}

/** The state the table wrote, as the harness shows it. */
async function expectState(state: State): Promise<void> {
  await expect
    .element(page.getByRole("status", { name: "State" }))
    .toHaveTextContent(JSON.stringify(state));
}

interface Person {
  readonly name: string;
  readonly role: string;
}

const people: readonly DataTableColumnFor<Person, State>[] = [
  { accessorKey: "name", id: "name", title: "Name" },
  { accessorKey: "role", id: "role", title: "Role" },
  // No title: the menu does not offer it, so it does not count.
  { cell: () => "Edit", header: () => "Actions", id: "actions" },
];

function People(): ReactElement {
  const [state, setState] = useState<State>({ hidden: ["name", "role"] });

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    store: {
      state,
      update: (next) => {
        setState(next);
      },
    },
  });

  return (
    <>
      <DataTableColumnVisibility table={table} columns={people} />
      <DataTable table={table} columns={people} data={[{ name: "Ada", role: "admin" }]} />
    </>
  );
}

interface Invoice {
  readonly q1: number;
  readonly q2: number;
}

const billing: readonly DataTableColumnFor<Invoice, State>[] = [
  {
    columns: [
      {
        columns: [{ accessorKey: "q1", id: "q1-amount", title: "Amount" }],
        id: "q1",
        title: "Q1",
      },
      {
        columns: [{ accessorKey: "q2", id: "q2-amount", title: "Amount" }],
        id: "q2",
        title: "Q2",
      },
    ],
    id: "billing",
    title: "Billing",
  },
];

function Invoices(): ReactElement {
  const [state, setState] = useState<State>({ hidden: ["q2-amount"] });

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    store: {
      state,
      update: (next) => {
        setState(next);
      },
    },
  });

  return <DataTableColumnVisibility table={table} columns={billing} />;
}

describe("the DataTableColumnVisibility", () => {
  it("hides a column in the state, on the same page, a group with its last column, and never the last column shown", async () => {
    expect.hasAssertions();

    await render(<Products />);

    await page.getByRole("button", { name: "Columns" }).click();
    await toggle("Price · Excl. VAT").click();

    await expect.element(header("Excl. VAT")).not.toBeInTheDocument();
    await expect.element(header("Price")).toBeVisible();
    await expectState({ hidden: ["net"], page: 2 });

    await toggle("Price · Incl. VAT").click();
    await expect.element(header("Price")).not.toBeInTheDocument();
    await expect.element(toggle("Name")).toBeDisabled();

    await toggle("Price · Excl. VAT").click();
    await toggle("Price · Incl. VAT").click();
    await expect.element(header("Incl. VAT")).toBeVisible();
    await expectState({ page: 2 });
  });

  it("never hides the last column shown, though the hides before it have not landed yet", async () => {
    expect.hasAssertions();

    await render(<Products held />);

    await page.getByRole("button", { name: "Columns" }).click();
    await toggle("Name").click();
    await toggle("Price · Excl. VAT").click();
    await toggle("Price · Incl. VAT").click();
    await userEvent.keyboard("{Escape}");
    await page.getByRole("button", { name: "Land the changes" }).click();

    await expectState({ hidden: ["name", "net"], page: 2 });
    await expect.element(header("Incl. VAT")).toBeVisible();
  });

  it("shows every column checked when the URL hides them all, and hides only the one unticked from there", async () => {
    expect.hasAssertions();

    await render(<Products initial={{ hidden: ["name", "net", "gross"] }} />);
    await expect.element(header("Name")).toBeVisible();

    await page.getByRole("button", { name: "Columns" }).click();

    for (const name of ["Name", "Price · Excl. VAT", "Price · Incl. VAT"])
      await expect.element(toggle(name)).toBeChecked();
    await toggle("Price · Excl. VAT").click();

    await expect.element(header("Excl. VAT")).not.toBeInTheDocument();
    await expect.element(header("Name")).toBeVisible();
    await expect.element(header("Incl. VAT")).toBeVisible();
    await expectState({ hidden: ["net"] });
  });

  it("counts the titled columns only to tell a URL that hides them all", async () => {
    expect.hasAssertions();

    await render(<People />);

    await expect.element(header("Name")).toBeVisible();
    await expect.element(header("Role")).toBeVisible();
    await expect.element(header("Actions")).toBeVisible();
    await page.getByRole("button", { name: "Columns" }).click();
    await expect.element(toggle("Name")).toBeChecked();
    await expect.element(toggle("Role")).toBeChecked();
  });

  it("ticks its columns in boxes, shown unticked too, and names a nested column by its whole path", async () => {
    expect.hasAssertions();

    await render(<Invoices />);

    await page.getByRole("button", { name: "Columns" }).click();
    const q1 = toggle("Billing · Q1 · Amount");
    const q2 = toggle("Billing · Q2 · Amount");
    await expect.element(q1).toBeChecked();
    await expect.element(q2).not.toBeChecked();

    function box(item: typeof q1): HTMLElement {
      return checkboxBox(item.element());
    }

    expect(box(q2).getBoundingClientRect().width).toBeGreaterThan(0);
    expect(box(q2).querySelector("svg")).toBeNull();
    expect(box(q1).querySelector("svg")).not.toBeNull();
  });
});
