import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import {
  booleanFilter,
  DataTableToolbar,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";

import { render } from "vitest-browser-react";

vi.setConfig({ testTimeout: 15_000 });

type State = {
  readonly onboarded?: boolean | undefined;
};

function Toolbar({ initial }: Readonly<{ initial: State }>): ReactElement {
  const store = useMemoryDataTableStore<State>(initial);

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    filters: { onboarded: booleanFilter({ title: "Onboarded" }) },
    store,
  });

  return (
    <>
      <DataTableToolbar table={table} />
      <output>{JSON.stringify(store.state)}</output>
    </>
  );
}

function chip(): Locator {
  return page.getByRole("group", { name: "Onboarded filter" }).getByRole("button").first();
}

describe("booleanFilter()", () => {
  it("holds false, not an empty value, once No is chosen", async () => {
    expect.hasAssertions();

    await render(<Toolbar initial={{}} />);

    await page.getByRole("button", { name: "Add filter" }).click();
    await page.getByRole("menuitem", { name: "Onboarded" }).click();
    await page.getByRole("menuitemradio", { name: "No" }).click();

    await expect.element(page.getByRole("status").last()).toHaveTextContent('{"onboarded":false}');
    await expect.element(chip()).toHaveTextContent("Onboarded:No");
  });

  it("marks the value held, and clears it", async () => {
    expect.hasAssertions();

    await render(<Toolbar initial={{ onboarded: true }} />);

    await chip().click();
    await expect
      .element(page.getByRole("menuitemradio", { name: "Yes" }))
      .toHaveAttribute("aria-checked", "true");
    await page.getByRole("menuitem", { name: "Clear" }).click();

    await expect.element(page.getByRole("status").last()).toHaveTextContent("{}");
  });
});
