import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  DataTableToolbar,
  multiSelectFilter,
  selectFilter,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { checkboxBox, elementOf, slot } from "@quack/ui/testing/dom";
import {
  minimumFilter,
  setup,
  chip,
  chipText,
  openChip,
  addFilter,
} from "#/data-table/toolbar-fixtures.tsx";
import type { State } from "#/data-table/toolbar-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

function Layout({ initial }: { initial: State }) {
  const store = useMemoryDataTableStore<State>(initial);

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    filters: {
      amount: minimumFilter,
      status: selectFilter({
        options: [{ label: "Active", value: "active" }],
        title: "Status",
      }),
      tags: multiSelectFilter({
        options: [
          { label: "VIP", value: "vip" },
          { label: "Beta", value: "beta" },
        ],
        title: "Tags",
      }),
    },
    store,
  });

  return (
    <DataTableToolbar table={table} search={{ "aria-label": "Search" }}>
      <button type="button">Export</button>
    </DataTableToolbar>
  );
}

/** Sets the size of the page for this test. */
function enlargeFont(): void {
  document.documentElement.style.fontSize = "120%";
  onTestFinished(() => {
    document.documentElement.style.fontSize = "";
  });
}

async function viewport(width: number) {
  const [initialWidth, initialHeight] = [innerWidth, innerHeight];
  await page.viewport(width, 800);
  onTestFinished(async () => {
    await page.viewport(initialWidth, initialHeight);
  });
}

function toolbar() {
  return slot("data-table-toolbar");
}

// A visually hidden live region is a pixel wide, a pixel outside: it shows nothing.
function shownBoxes(): DOMRect[] {
  const boxes: DOMRect[] = [];

  for (const element of toolbar().querySelectorAll(":not(.sr-only)")) {
    const box = element.getBoundingClientRect();

    if (box.width > 0) boxes.push(box);
  }

  return boxes;
}

function firstLine() {
  return toolbar().getBoundingClientRect().top;
}

function Long() {
  const store = useMemoryDataTableStore<State>({ tags: ["vip", "beta"] });

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    filters: {
      tags: multiSelectFilter({
        options: [
          { label: "Very important people of the year", value: "vip" },
          { label: "Beta testers of the new release", value: "beta" },
        ],
        title: "Tags",
      }),
    },
    store,
  });

  return <DataTableToolbar table={table} />;
}

function optionBox(name: string) {
  return checkboxBox(page.getByRole("menuitemcheckbox", { name }).element());
}

describe("the DataTableToolbar layout", () => {
  it.each([{ direction: "ltr" as const }, { direction: "rtl" as const }])(
    "holds its content in a narrow page with a large font, $direction",
    async ({ direction }) => {
      expect.hasAssertions();

      await viewport(340);
      enlargeFont();
      await render(
        <div dir={direction}>
          <Layout initial={{ status: "active", tags: ["vip"] }} />
        </div>,
      );
      await expect.element(chip("Tags")).toBeVisible();

      const frame = toolbar().getBoundingClientRect();
      expect(toolbar().scrollWidth).toBeLessThanOrEqual(toolbar().clientWidth);

      for (const box of shownBoxes()) {
        expect(box.left).toBeGreaterThanOrEqual(frame.left - 0.5);
        expect(box.right).toBeLessThanOrEqual(frame.right + 0.5);
      }
    },
  );

  it("keeps the app's actions on the first line as the filters wrap", async () => {
    expect.hasAssertions();

    await viewport(760);
    await render(<Layout initial={{ status: "active", tags: ["vip"] }} />);
    const search = page.getByRole("searchbox", { name: "Search" });
    const exportButton = page.getByRole("button", { name: "Export" });
    await expect.element(exportButton).toBeVisible();

    function top(locator: typeof search) {
      return locator.element().getBoundingClientRect().top;
    }

    await addFilter("Amount");
    await userEvent.keyboard("{Escape}");
    await expect.element(chip("Amount")).toBeVisible();

    // The filters wrapped onto another line, and the actions stayed on the first.
    const reset = page.getByRole("button", { name: "Clear filters" });
    expect(top(reset) - firstLine()).toBeGreaterThan(30);
    expect(top(exportButton) - firstLine()).toBeLessThan(8);
    expect(top(search) - firstLine()).toBeLessThan(8);
  });
});

describe("the DataTableToolbar focus on the search", () => {
  function search() {
    return elementOf(HTMLInputElement, page.getByRole("searchbox", { name: "Search" }).element());
  }

  it("focuses the search after a removal, its text left as it is", async () => {
    expect.hasAssertions();

    await setup({ search: "ada", status: "active" });

    await page.getByRole("button", { name: "Remove the Status filter" }).click();

    await expect.element(search()).toHaveFocus();
    expect(search().selectionStart).toBe(search().selectionEnd);
  });

  it("selects the text of the search a column header asks for", async () => {
    expect.hasAssertions();

    await setup({ search: "ada" });

    await page.getByRole("button", { name: "Search instead" }).click();

    await expect.element(search()).toHaveFocus();
    expect([search().selectionStart, search().selectionEnd]).toStrictEqual([0, 3]);
  });
});

describe("the DataTableToolbar chip look", () => {
  it("shows its button can be clicked, and lights it up on hover", async () => {
    expect.hasAssertions();

    await setup({ status: "active" });
    await expect.element(chipText("Status")).toBeVisible();
    const element = chipText("Status").element();
    // The pointer may rest where an earlier test left it: it leaves the chip first.
    await page.getByRole("button", { name: "Export" }).hover();
    await expect.poll(() => element.getAnimations().length).toBe(0);
    const rest = getComputedStyle(element).backgroundColor;

    expect(getComputedStyle(element).cursor).toBe("pointer");
    await chipText("Status").hover();
    await expect.poll(() => getComputedStyle(element).backgroundColor).not.toBe(rest);
  });
});

describe("the DataTableToolbar chip at phone width", () => {
  it("keeps a long summary on one line, inside the toolbar", async () => {
    expect.hasAssertions();

    await viewport(375);

    await render(<Long />);
    const trigger = chipText("Tags");
    await expect.element(trigger).toBeVisible();

    const element = trigger.element();
    expect(element.scrollHeight).toBeLessThanOrEqual(element.clientHeight + 1);
    const box = chip("Tags").element().getBoundingClientRect();
    expect(box.height).toBeLessThanOrEqual(33);
    expect(box.right).toBeLessThanOrEqual(toolbar().getBoundingClientRect().right + 0.5);
  });
});

describe("the DataTableToolbar chip of several options", () => {
  it("ticks its options in boxes, empty when unticked, filled with a check when ticked", async () => {
    expect.hasAssertions();

    await setup({ tags: ["vip"] });
    await openChip("Tags");

    await expect.element(page.getByRole("menuitemcheckbox", { name: "VIP" })).toBeVisible();

    const empty = getComputedStyle(optionBox("Beta"));
    expect(empty.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(empty.borderTopWidth).toBe("1px");
    expect(optionBox("Beta").querySelector("svg")).toBeNull();
    expect(getComputedStyle(optionBox("VIP")).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(optionBox("VIP").querySelector("svg")).not.toBeNull();
  });
});
