import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import type { DataTableColumn } from "@quack/ui/data-table";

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

function checkbox(name: string): Locator {
  return page.getByRole("checkbox", { name });
}

function selectAll(): Locator {
  return checkbox("Select all rows shown");
}

/** The bar, shown while rows are selected, named by how many. */
function bar(count: number): Locator {
  return page.getByRole("region", { name: `${count} selected` });
}

/** Ticks Ada, then clears the selection from the bar. */
async function selectAdaThenClear(): Promise<void> {
  await checkbox("Select Ada").click();
  await bar(1).getByRole("button", { name: "Clear selection" }).click();
}

type Search = {
  readonly search?: string | undefined;
  readonly orderBy?: "name" | undefined;
};

export { people, columns, checkbox, selectAll, bar, selectAdaThenClear };

export type { Person, Search };
