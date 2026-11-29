import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";
import type { ReactElement } from "react";
import type { Mock } from "vite-plus/test";
import type { Locator } from "vite-plus/test/browser";

import {
  DataTable,
  useDataTable,
  useDataTableSelection,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import type { DataTableColumnFor, RowLinkProps } from "@quack/ui/data-table";
import { elementOf, slot } from "@quack/ui/testing/dom";

vi.setConfig({ testTimeout: 15_000 });

interface Person {
  readonly id: string;
  readonly name: string;
  readonly city: string;
}

type State = {
  readonly page?: number | undefined;
  readonly orderBy?: "name" | undefined;
  readonly dir?: "asc" | "desc" | undefined;
  readonly hidden?: readonly string[] | undefined;
  readonly pinned?: readonly string[] | undefined;
};

const people: readonly Person[] = [
  { city: "London", id: "p-1", name: "Ada Lovelace" },
  { city: "Wilmslow", id: "p-2", name: "Alan Turing" },
];

type OnAction = (id: string) => void;

const wide = "inline-block w-80";

function columnsWith(onAction: OnAction): readonly DataTableColumnFor<Person, State>[] {
  return [
    {
      accessorKey: "name",
      cell: ({ getValue }) => <span className={wide}>{String(getValue())}</span>,
      id: "name",
      title: "Name",
    },
    {
      accessorKey: "city",
      cell: ({ getValue }) => <span className={wide}>{String(getValue())}</span>,
      id: "city",
      title: "City",
    },
    {
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => {
            onAction(row.original.id);
          }}
        >
          Edit {row.original.name}
        </button>
      ),
      header: () => <span className="sr-only">Actions</span>,
      id: "actions",
      sticky: "end",
    },
  ];
}

function linkOf(person: Person, props: RowLinkProps): ReactElement {
  return <a href={`#${person.id}`} aria-label={person.name} {...props} />;
}

function People({
  onAction,
  pinned,
  selectable = false,
}: Readonly<{
  onAction: OnAction;
  pinned?: readonly string[];
  selectable?: boolean;
}>): ReactElement {
  const store = useMemoryDataTableStore<State>({ ...(pinned && { pinned }) });
  const table = useDataTable({ defaultSorting: { column: "name", direction: "asc" }, store });
  const selection = useDataTableSelection<Person>();

  return (
    <div className="flex h-75 w-100 flex-col">
      <DataTable
        table={table}
        columns={columnsWith(onAction)}
        data={people}
        label="People"
        getRowId={(person) => person.id}
        rowLink={linkOf}
        {...(selectable && { selection })}
      />
    </div>
  );
}

async function setup(
  props: Readonly<{ pinned?: readonly string[]; selectable?: boolean }> = {},
): Promise<Mock<OnAction>> {
  const onAction = vi.fn<OnAction>();
  const { pathname, search } = location;
  onTestFinished(() => {
    history.replaceState(null, "", pathname + search);
  });
  await render(<People onAction={onAction} {...props} />);
  await expect.element(page.getByText("Alan Turing", { exact: true })).toBeVisible();

  return onAction;
}

/** What a click at the center of `element` lands on. */
function centerOf(element: Element): Element | null {
  const box = element.getBoundingClientRect();

  return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
}

function rowOf(name: string): Locator {
  return page.getByRole("row").filter({ hasText: name });
}

describe("the DataTable with rowLink", () => {
  it("links each row once for assistive tech, by its accessible name", async () => {
    expect.hasAssertions();

    await setup({ selectable: true });

    expect(
      page
        .getByRole("link")
        .elements()
        .map((link) => link.getAttribute("href")),
    ).toStrictEqual(["#p-1", "#p-2"]);
    await expect.element(page.getByRole("link", { name: "Alan Turing" })).toBeInTheDocument();
    // Every cell but the checkbox's: the name, the city, and the actions.
    expect(rowOf("Alan Turing").element().querySelectorAll("a[href='#p-2']")).toHaveLength(3);
  });

  it("follows the link of a row clicked in one of its cells", async () => {
    expect.hasAssertions();

    await setup();

    // The cell, not its text: the link covers the text, and would take the click from it.
    await rowOf("Alan Turing").getByRole("cell").first().click();

    expect(location.hash).toBe("#p-2");
  });

  it("follows the link of the row focused with Enter", async () => {
    expect.hasAssertions();

    await setup();
    const row = rowOf("Ada Lovelace");
    elementOf(HTMLElement, row.element()).focus();
    await expect.element(row).toHaveFocus();

    await userEvent.keyboard("{ArrowDown}{Enter}");

    expect(location.hash).toBe("#p-2");
  });

  it("leaves the controls of a row to their own action", async () => {
    expect.hasAssertions();

    const onAction = await setup();

    await page.getByRole("button", { name: "Edit Ada Lovelace" }).click();

    expect(onAction).toHaveBeenCalledWith("p-1");
    expect(location.hash).toBe("");
  });

  it("keeps the pinned cells and their checkboxes above the links of the cells that slide under them", async () => {
    expect.hasAssertions();

    await setup({ pinned: ["name"], selectable: true });
    const name = elementOf(HTMLElement, rowOf("Ada Lovelace").getByRole("cell").nth(1).element());
    const checkbox = page.getByRole("checkbox", { name: "Select row" }).first();

    function city(): DOMRect {
      return rowOf("Ada Lovelace").getByText("London").element().getBoundingClientRect();
    }

    const nameRight = name.getBoundingClientRect().right;

    slot("scroll-area-viewport").scrollLeft = 300;

    // The city slides under the pinned name: what is hit there is the name's cell, not the city's link.
    await expect.poll(() => city().left).toBeLessThan(nameRight);
    expect(name.contains(centerOf(name))).toBe(true);
    const checkboxElement = checkbox.element();

    expect(checkboxElement.contains(centerOf(checkboxElement))).toBe(true);
    await checkbox.click();
    await expect.element(checkbox).toBeChecked();
    expect(location.hash).toBe("");
  });
});
