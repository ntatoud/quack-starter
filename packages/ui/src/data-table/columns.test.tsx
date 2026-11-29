import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { DataTable } from "@quack/ui/data-table";
import type { DataTableColumnFor, DataTableHeaders } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";

vi.setConfig({ testTimeout: 15_000 });

interface Person {
  readonly name: string;
  readonly role: string;
  readonly team: string;
}

type People = {
  readonly orderBy?: "name" | undefined;
  readonly role?: "admin" | undefined;
  readonly team?: "core" | undefined;
};

describe("the DataTable column groups", () => {
  function group(id: string, title: string) {
    return {
      columns: [
        { accessorKey: "a", id: `${id}-a`, title: `${title} A` },
        { accessorKey: "b", id: `${id}-b`, title: `${title} B` },
      ],
      id,
      title,
    };
  }

  function shadow(name: string) {
    return getComputedStyle(page.getByRole("columnheader", { exact: true, name }).element())
      .boxShadow;
  }

  // A side line: a horizontal offset of a pixel. The line under the header, a vertical one, is not.
  const startEdge = /\) 1px 0px 0px/u;
  const endEdge = /\) -1px 0px 0px/u;

  it.each([
    { groups: "two groups", titles: ["One", "Two"] },
    { groups: "a group alone", titles: ["One"] },
  ])("draws no side line beside $groups", async ({ titles }) => {
    expect.hasAssertions();

    await render(
      <DataTable
        columns={titles.map((title) => group(title.toLowerCase(), title))}
        data={[{ first: 1, second: 2 }]}
      />,
    );
    await expect.element(page.getByRole("table")).toBeVisible();

    for (const title of titles) {
      expect(shadow(title)).not.toMatch(startEdge);
      expect(shadow(title)).not.toMatch(endEdge);
    }
  });
});

describe("the DataTable hidden columns", () => {
  it("hides titled columns only: a URL cannot hide the actions", async () => {
    expect.hasAssertions();

    await render(
      <DataTable
        table={{
          hiddenColumns: ["actions"],
          openFilter: vi.fn<() => void>(),
          sortHeader: () => ({ onSort: vi.fn<() => void>(), sorted: undefined }),
          sorting: { column: "name", direction: "asc" },
        }}
        columns={[
          { accessorKey: "name", id: "name", title: "Name" },
          { cell: () => "Edit", header: () => "Actions", id: "actions" },
        ]}
        data={[{ name: "Ada" }]}
      />,
    );

    await expect.element(page.getByRole("cell", { name: "Edit" })).toBeVisible();
    await expect.element(page.getByRole("columnheader", { name: "Actions" })).toBeVisible();
  });
});

// Checked by the compiler, never run: each `@ts-expect-error` fails the typecheck once its line compiles.
export function columnTyping(
  table: DataTableHeaders<"name", "role">,
): readonly (ReactElement | DataTableColumnFor<Person, People, "role">)[] {
  const columns: readonly DataTableColumnFor<Person, People, "role">[] = [
    {
      accessorKey: "name",
      filter: "search",
      id: "name",
      sortable: true,
      title: "Name",
    },
    { accessorKey: "role", filter: "role", id: "role", title: "Role" },
  ];

  const team: DataTableColumnFor<Person, People, "role"> = {
    // @ts-expect-error -- the table has no filter on the team.
    filter: "team",
    id: "team",
    title: "Team",
  };

  // @ts-expect-error -- the state does not sort by the role.
  const role: DataTableColumnFor<Person, People, "role"> = {
    id: "role",
    sortable: true,
    title: "Role",
  };

  const group: DataTableColumnFor<Person, People, "role"> = {
    columns: [
      // @ts-expect-error -- a column of a group sorts only by what the state sorts by.
      { id: "team", sortable: true, title: "Team" },
    ],
    id: "people",
    title: "People",
  };

  return [<DataTable key="table" table={table} columns={columns} data={[]} />, team, role, group];
}

export type { People, Person };
