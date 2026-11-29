import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { DataTable } from "@quack/ui/data-table";
import type { DataTableColumn } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf } from "@quack/ui/testing/dom";

vi.setConfig({ testTimeout: 15_000 });

describe("the DataTable with onRowClick", () => {
  interface Clickable {
    id: string;
    name: string;
  }

  const people: readonly Clickable[] = [
    { id: "p-1", name: "Ada" },
    { id: "p-2", name: "Alan" },
  ];

  async function setupClickable() {
    const onRowClick = vi.fn<(id: string) => void>();
    const onAction = vi.fn<(id: string) => void>();

    const columns: readonly DataTableColumn<Clickable>[] = [
      { accessorKey: "name", id: "name", title: "Name" },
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

    await render(
      <DataTable
        columns={columns}
        data={people}
        label="People"
        getRowId={(person) => person.id}
        onRowClick={(person) => {
          onRowClick(person.id);
        }}
      />,
    );

    return { onAction, onRowClick };
  }

  it("opens a row clicked anywhere, and from the keyboard with Enter", async () => {
    expect.hasAssertions();

    const { onRowClick } = await setupClickable();

    await page.getByRole("cell", { exact: true, name: "Alan" }).click();
    expect(onRowClick).toHaveBeenLastCalledWith("p-2");

    const firstRow = page.getByRole("row", { name: /Ada/u });
    elementOf(HTMLElement, firstRow.element()).focus();
    await expect.element(firstRow).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenLastCalledWith("p-1");
  });

  it("leaves the controls of a row to their own action", async () => {
    expect.hasAssertions();

    const { onRowClick, onAction } = await setupClickable();

    await page.getByRole("button", { name: "Edit Ada" }).click();

    expect(onAction).toHaveBeenCalledWith("p-1");
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("keeps the actions column at the end while the others scroll", async () => {
    expect.hasAssertions();

    await setupClickable();

    const cell = elementOf(
      HTMLElement,
      page.getByRole("button", { name: "Edit Ada" }).element().parentElement,
    );

    expect(getComputedStyle(cell).position).toBe("sticky");
  });
});

describe("the DataTable rows and the middle button", () => {
  it("opens a row on a middle click, telling it so, but not from its own controls", async () => {
    expect.hasAssertions();

    const onRowClick = vi.fn<(name: string, event: { readonly type: string }) => void>();
    await render(
      <DataTable
        columns={[
          { accessorKey: "name", id: "name", title: "Name" },
          {
            cell: () => <button type="button">Edit</button>,
            header: () => "Actions",
            id: "actions",
          },
        ]}
        data={[{ name: "Ada" }]}
        onRowClick={(row, event) => {
          onRowClick(row.name, event);
        }}
      />,
    );

    function middle() {
      return new MouseEvent("auxclick", {
        bubbles: true,
        button: 1,
        cancelable: true,
      });
    }

    page.getByRole("cell", { name: "Ada" }).element().dispatchEvent(middle());
    expect(onRowClick).toHaveBeenCalledExactlyOnceWith(
      "Ada",
      expect.objectContaining({ button: 1, type: "auxclick" }),
    );

    page.getByRole("button", { name: "Edit" }).element().dispatchEvent(middle());
    expect(onRowClick).toHaveBeenCalledOnce();
  });
});

describe("the DataTable rows and modifier keys", () => {
  it("leaves Alt and Ctrl with an arrow to the browser, ignores Shift, and goes to an end with Cmd", async () => {
    expect.hasAssertions();

    await render(
      <DataTable
        columns={[{ accessorKey: "name", id: "name", title: "Name" }]}
        data={["Ada", "Alan", "Grace", "Linus"].map((name) => ({ name }))}
        onRowClick={vi.fn<() => void>()}
      />,
    );

    function row(name: string) {
      return page.getByRole("row", { name });
    }

    elementOf(HTMLElement, row("Alan").element()).focus();
    await expect.element(row("Alan")).toHaveFocus();

    function press(init: KeyboardEventInit) {
      const event = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      });

      document.activeElement?.dispatchEvent(event);

      return event;
    }

    expect(press({ altKey: true, key: "ArrowDown" }).defaultPrevented).toBe(false);
    expect(press({ ctrlKey: true, key: "ArrowDown" }).defaultPrevented).toBe(false);
    press({ key: "ArrowDown", shiftKey: true });
    await expect.element(row("Alan")).toHaveFocus();

    expect(press({ key: "ArrowDown", metaKey: true }).defaultPrevented).toBe(true);
    await expect.element(row("Linus")).toHaveFocus();
    press({ key: "ArrowUp", metaKey: true });
    await expect.element(row("Ada")).toHaveFocus();
  });
});
