import { describe, expect, it, vi } from "vite-plus/test";
import type { ReactElement } from "react";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import {
  DataTablePagination,
  DataTableToolbar,
  selectFilter,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import type { DataTableStore } from "@quack/ui/data-table";

import { render } from "vitest-browser-react";

vi.setConfig({ testTimeout: 15_000 });

function LocalTable(): ReactElement {
  const store = useMemoryDataTableStore<State>();

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    store,
  });

  return (
    <>
      <DataTableToolbar table={table} search={{ "aria-label": "Search" }} />
      <output aria-label="State">{JSON.stringify(table.state)}</output>
      {/* The footer of a table, wide enough for every page. */}
      <div className="@container">
        <DataTablePagination table={table} pages={3} aria-label="Pages" />
      </div>
    </>
  );
}

function pages(): Locator {
  return page.getByRole("navigation", { name: "Pages" });
}

function state(): Locator {
  return page.getByRole("status", { name: "State" });
}

describe("useDataTable with a store that has no addresses", () => {
  it("pages with buttons, since memory has no addresses", async () => {
    expect.hasAssertions();

    await render(<LocalTable />);

    expect(pages().getByRole("link").elements()).toHaveLength(0);
    await pages().getByRole("button", { name: "Page 2" }).click();

    await expect.element(state()).toHaveTextContent('{"page":2}');
    await expect
      .element(pages().getByRole("button", { name: "Page 2" }))
      .toHaveAttribute("aria-current", "page");
    await expect.element(pages().getByRole("button", { name: "Previous" })).toBeEnabled();
  });
});

export type State = {
  readonly page?: number | undefined;
  readonly search?: string | undefined;
  readonly orderBy?: "name" | undefined;
  readonly dir?: "asc" | "desc" | undefined;
};

// Checked by the compiler, never run: each `@ts-expect-error` fails the typecheck once its line compiles.
export function typing(
  store: DataTableStore<State & { readonly role?: "admin" | "user" | undefined }>,
  anyRole: string,
): () => readonly unknown[] {
  const admin = selectFilter({ options: [{ label: "Admin", value: "admin" }], title: "Role" });
  const loose = selectFilter({ options: [{ label: "Admin", value: anyRole }], title: "Role" });

  return () => {
    useDataTable({
      defaultSorting: { column: "name", direction: "asc" },
      store,
    }).filter(
      // @ts-expect-error -- the table has no filter for the role, a field of its state all the same.
      "role",
      "admin",
    );

    return [
      // A filter may offer part of a field's values.
      useDataTable({
        defaultSorting: { column: "name", direction: "asc" },
        filters: { role: admin },
        store,
      }),
      useDataTable({
        defaultSorting: { column: "name", direction: "asc" },
        // @ts-expect-error -- the state has no field `team`.
        filters: { team: admin },
        store,
      }),
      useDataTable({
        defaultSorting: { column: "name", direction: "asc" },
        // @ts-expect-error -- `search` is the search, not a filter.
        filters: { search: admin },
        store,
      }),
      useDataTable({
        defaultSorting: { column: "name", direction: "asc" },
        // @ts-expect-error -- a filter that may write any text does not fit a field of two values.
        filters: { role: loose },
        store,
      }),
    ];
  };
}
