import { useState } from "react";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  DataTableFilterPopover,
  DataTableToolbar,
  multiSelectFilter,
  selectFilter,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import type { DataTableFilter, DataTableOptionsStatus, DataTableStore } from "@quack/ui/data-table";

import { render } from "vitest-browser-react";
import { checkboxBox, elementOf, slot } from "@quack/ui/testing/dom";

vi.setConfig({ testTimeout: 15_000 });

const nextTask = 0;

type Range = {
  readonly min?: number | undefined;
};

type State = {
  readonly page?: number | undefined;
  readonly search?: string | undefined;
  readonly orderBy?: "name" | undefined;
  readonly dir?: "asc" | "desc" | undefined;
  readonly status?: "active" | "invited" | undefined;
  // Any text: a URL typed by hand may hold a tag the options do not.
  readonly tags?: readonly string[] | undefined;
  readonly amount?: Range | undefined;
};

// A filter the toolbar knows nothing of: a minimum, typed in a form.
const minimumFilter: DataTableFilter<Range> = {
  editor: ({ trigger, title, value, onValueChange, open, onOpenChange }) => (
    <DataTableFilterPopover trigger={trigger} title={title} open={open} onOpenChange={onOpenChange}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const text = new FormData(event.currentTarget).get("min");
          onValueChange({ min: text === "" ? undefined : Number(text) });
          onOpenChange(false);
        }}
      >
        <input name="min" aria-label="Minimum" type="number" defaultValue={value?.min} />
        <button type="submit">Apply</button>
      </form>
    </DataTableFilterPopover>
  ),
  summary: (value) => `≥ ${value.min}`,
  title: "Amount",
};

async function setup(
  initial: State = {},
  status: DataTableOptionsStatus = {},
  // A router applies a change a render later than the toolbar's own state; `'held'` holds the changes until "Land the
  // changes" is clicked, as a slow router would.
  { later = false, searchable = true }: { later?: boolean | "held"; searchable?: boolean } = {},
) {
  const states: State[] = [];
  const held: ((state: State) => State)[] = [];

  function Table() {
    const [state, setState] = useState<State>(initial);

    function apply(change: (state: State) => State) {
      setState((current) => {
        const result = change(current);
        states.push(result);

        return result;
      });
    }

    const store: DataTableStore<State> = {
      state,
      update: (next) => {
        if (later === "held") held.push(next);
        else if (later)
          setTimeout(() => {
            apply(next);
          }, nextTask);
        else apply(next);
      },
    };

    const table = useDataTable({
      defaultSorting: { column: "name", direction: "asc" },
      filters: {
        amount: minimumFilter,
        status: selectFilter({
          options: [
            { count: 12, label: "Active", value: "active" },
            { count: 3, label: "Invited", value: "invited" },
          ],
          title: "Status",
          ...status,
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
      <>
        <DataTableToolbar table={table} {...(searchable && { search: { "aria-label": "Search" } })}>
          <button type="button">Export</button>
        </DataTableToolbar>
        <button
          type="button"
          onClick={() => {
            table.openFilter("tags");
          }}
        >
          Filter the tags
        </button>
        <button
          type="button"
          onClick={() => {
            table.openFilter("search");
          }}
        >
          Search instead
        </button>
        <button
          type="button"
          onClick={() => {
            setState({});
          }}
        >
          Go back
        </button>
        <button
          type="button"
          onClick={() => {
            setState(initial);
          }}
        >
          Go forward
        </button>
        <button
          type="button"
          onClick={() => {
            for (const next of held.splice(0)) {
              apply(next);
            }
          }}
        >
          Land the changes
        </button>
      </>
    );
  }

  const screen = await render(<Table />);

  return {
    last: () => states.at(-1),
    states,
    unmount: async () => {
      await screen.unmount();
    },
  };
}

/** Clicks a button of the page from a script: a modal menu leaves no pointer through, and keeps the focus. */
function clickBehindMenu(name: string) {
  elementOf(
    HTMLElement,
    page.getByRole("button", { exact: true, includeHidden: true, name }).element(),
  ).click();
}

function chip(title: string) {
  return page.getByRole("group", { name: `${title} filter` });
}

/** What the chip shows: its button, without what its live region says. */
function chipText(title: string) {
  return chip(title).getByRole("button").first();
}

async function openChip(title: string) {
  await chipText(title).click();
}

async function addFilter(title: string) {
  await page.getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("menuitem", { name: title }).click();
}

// A toolbar with one filter, Owner, which holds "ada" and whose options are in the state `status`.
function OwnerToolbar({ status }: { status: DataTableOptionsStatus }) {
  const store = useMemoryDataTableStore<{ readonly owner?: string | undefined }>({ owner: "ada" });

  const table = useDataTable({
    defaultSorting: { column: "name", direction: "asc" },
    filters: { owner: selectFilter({ options: [], title: "Owner", ...status }) },
    store,
  });

  return <DataTableToolbar table={table} />;
}

/** What the chip of the Owner says aloud. */
function announced() {
  return chip("Owner").getByRole("status");
}

describe("the DataTableToolbar", () => {
  it("shows the filters that hold a value, offers the others, and the app's own actions", async () => {
    expect.hasAssertions();

    await setup({ status: "invited" });

    await expect.element(chipText("Status")).toHaveTextContent("Status:Invited");
    await expect.element(page.getByRole("button", { name: "Export" })).toBeVisible();
    await page.getByRole("button", { name: "Add filter" }).click();
    expect(
      page
        .getByRole("menuitem")
        .elements()
        .map((item) => item.textContent),
    ).toStrictEqual(["Amount", "Tags"]);
  });

  it("opens a filter once added, keeps it with no value, and counts its options", async () => {
    expect.hasAssertions();

    const { last } = await setup();

    await addFilter("Status");
    await expect.element(page.getByRole("menuitemradio", { name: "Active 12" })).toBeVisible();
    await page.getByRole("menuitemradio", { name: "Active 12" }).click();

    await expect.element(chipText("Status")).toHaveTextContent("Status:Active");
    expect(last()).toStrictEqual({ status: "active" });
  });

  it("removes a filter: its value goes, and the focus moves to the search", async () => {
    expect.hasAssertions();

    const { last } = await setup({ status: "active" });

    await page.getByRole("button", { name: "Remove the Status filter" }).click();

    expect(last()).toStrictEqual({});
    await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveFocus();
    expect(chip("Status").elements()).toHaveLength(0);
  });

  it("keeps a multiple filter shown once emptied from its menu", async () => {
    expect.hasAssertions();

    await setup();

    await page.getByRole("button", { name: "Filter the tags" }).click();
    await page.getByRole("menuitemcheckbox", { name: "VIP" }).click();
    await expect.element(chipText("Tags")).toHaveTextContent("Tags:VIP");
    await page.getByRole("menuitemcheckbox", { name: "VIP" }).click();

    await expect.element(chipText("Tags")).toHaveTextContent("Tags:Select");
  });

  it("keeps a filter emptied from its editor shown, when the store applies the change later", async () => {
    expect.hasAssertions();

    const { last } = await setup({ tags: ["vip"] }, {}, { later: true });

    await openChip("Tags");
    await page.getByRole("menuitemcheckbox", { name: "VIP" }).click();

    await expect.element(chipText("Tags")).toHaveTextContent("Tags:Select");
    await expect.poll(last).toEqual({});
    await expect.element(chipText("Tags")).toHaveTextContent("Tags:Select");
  });

  it("hides a filter opened while it held a value, once its value goes from outside", async () => {
    expect.hasAssertions();

    await setup({ tags: ["vip"] });

    await page.getByRole("button", { name: "Filter the tags" }).click();
    await userEvent.keyboard("{Escape}");
    await page.getByRole("button", { exact: true, name: "Go back" }).click();

    await expect.poll(() => chip("Tags").elements()).toHaveLength(0);
  });

  it.each([
    { later: false, store: "at once" },
    { later: true, store: "a render later" },
  ])(
    "hides a chip when its value goes from outside, with a store that applies changes $store",
    async ({ later }) => {
      expect.hasAssertions();

      await setup({ status: "active" }, {}, { later });
      await expect.element(chip("Status")).toBeVisible();

      await page.getByRole("button", { exact: true, name: "Go back" }).click();

      await expect.poll(() => chip("Status").elements()).toHaveLength(0);
    },
  );

  it("keeps an option ticked again before its clearing was applied", async () => {
    expect.hasAssertions();

    const { last } = await setup({ tags: ["vip"] }, {}, { later: "held" });

    await openChip("Tags");
    await page.getByRole("menuitemcheckbox", { name: "VIP" }).click();
    await page.getByRole("menuitemcheckbox", { name: "VIP" }).click();
    await userEvent.keyboard("{Escape}");
    await page.getByRole("button", { name: "Land the changes" }).click();

    await expect.element(chipText("Tags")).toHaveTextContent("Tags:VIP");
    await expect.poll(last).toEqual({ tags: ["vip"] });
    await expect.element(chipText("Tags")).toHaveTextContent("Tags:VIP");
  });

  it("hides a chip on Back once a value followed its emptying before the emptying landed", async () => {
    expect.hasAssertions();

    const { last } = await setup({ tags: ["vip"] }, {}, { later: "held" });

    await openChip("Tags");

    for (const name of ["VIP", "Beta"]) await page.getByRole("menuitemcheckbox", { name }).click();

    await userEvent.keyboard("{Escape}");
    await page.getByRole("button", { name: "Land the changes" }).click();
    await expect.poll(last).toEqual({ tags: ["beta"] });
    await expect.element(chipText("Tags")).toHaveTextContent("Tags:Beta");

    await page.getByRole("button", { exact: true, name: "Go back" }).click();

    await expect.poll(() => chip("Tags").elements()).toHaveLength(0);
  });

  it("counts every quick tick, with a store that has not applied the first yet", async () => {
    expect.hasAssertions();

    const { last } = await setup({}, {}, { later: "held" });

    await page.getByRole("button", { name: "Filter the tags" }).click();
    await page.getByRole("menuitemcheckbox", { name: "VIP" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Beta" }).click();
    await userEvent.keyboard("{Escape}");
    await page.getByRole("button", { name: "Land the changes" }).click();

    await expect.poll(last).toEqual({ tags: ["vip", "beta"] });
    await expect.element(chipText("Tags")).toHaveTextContent("Tags:VIP, Beta");
  });

  it("resets a search still on its way: nothing is left of it", async () => {
    expect.hasAssertions();

    const { last } = await setup({ status: "active" });
    // The search waits before it runs: the clock skips the wait.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    await page.getByRole("searchbox", { name: "Search" }).fill("foo");
    await page.getByRole("button", { name: "Clear filters" }).click();

    await vi.advanceTimersByTimeAsync(1000);
    expect(last()).toStrictEqual({});
    await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveValue("");
  });

  it("names a value still loading, and says aloud when its options are on their way, once open", async () => {
    expect.hasAssertions();

    await render(<OwnerToolbar status={{ loading: true }} />);

    await expect.element(chipText("Owner")).toHaveTextContent("Owner:ada (loading)");
    // Closed, it has nothing to say.
    await expect.element(announced()).toHaveTextContent("");

    await openChip("Owner");
    await expect.element(announced()).toHaveTextContent("Loading the options");
  });

  it("still says how many options it has while they refetch in the background", async () => {
    expect.hasAssertions();

    await setup({ status: "active" }, { loading: true });

    await openChip("Status");
    await expect.element(chip("Status").getByRole("status")).toHaveTextContent("2 options");
  });

  it("shows a value the options do not hold once, though the URL repeats it", async () => {
    expect.hasAssertions();

    await setup({ tags: ["gone", "gone"] });

    await expect.element(chipText("Tags")).toHaveTextContent("Tags:gone (not an option)");
    await openChip("Tags");
    expect(
      page.getByRole("menuitemcheckbox", { name: "gone (not an option)" }).elements(),
    ).toHaveLength(1);
  });

  it("shows a value the options do not hold, and keeps it when another is ticked", async () => {
    expect.hasAssertions();

    const { last } = await setup({ tags: ["gone"] });

    await expect.element(chipText("Tags")).toHaveTextContent("Tags:gone (not an option)");
    await openChip("Tags");
    await page.getByRole("menuitemcheckbox", { name: "Beta" }).click();

    expect(last()).toStrictEqual({ tags: ["beta", "gone"] });
  });

  it("says when its options are on their way, and when they could not be loaded", async () => {
    expect.hasAssertions();

    const retry = vi.fn<() => void>();
    await setup({ status: "active" }, { loading: true });
    await openChip("Status");
    await expect.element(page.getByRole("menuitemradio", { name: "Active 12" })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    await setup({ status: "invited" }, { error: { retry } });
    await page
      .getByRole("group", { name: "Status filter" })
      .last()
      .getByRole("button")
      .first()
      .click();
    await expect
      .element(page.getByRole("status").filter({ hasText: "options" }).last())
      .toHaveTextContent("Could not load the options");
    await userEvent.keyboard("{Escape}");
    await page
      .getByRole("group", { name: "Status filter" })
      .last()
      .getByRole("button")
      .first()
      .click();
    await page.getByRole("menuitem", { name: "Try again" }).click();

    expect(retry).toHaveBeenCalledOnce();
  });

  it("edits a filter of its own kind, which the toolbar frames like any other", async () => {
    expect.hasAssertions();

    const { last } = await setup();

    await addFilter("Amount");
    await expect.element(page.getByRole("spinbutton", { name: "Minimum" })).toHaveFocus();
    await page.getByRole("spinbutton", { name: "Minimum" }).fill("10");
    await page.getByRole("button", { name: "Apply" }).click();

    await expect.element(chipText("Amount")).toHaveTextContent("Amount:≥ 10");
    expect(last()).toStrictEqual({ amount: { min: 10 } });
  });

  it("resets the search and every filter, and is gone once nothing narrows the rows", async () => {
    expect.hasAssertions();

    const { last } = await setup({ search: "ada", status: "active", tags: ["vip"] });

    await page.getByRole("button", { name: "Clear filters" }).click();

    expect(last()).toStrictEqual({});
    await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveValue("");
    await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveFocus();
    expect(chip("Status").elements()).toHaveLength(0);
    expect(page.getByRole("button", { name: "Clear filters" }).elements()).toHaveLength(0);
  });

  it.each([
    { later: false, store: "at once" },
    { later: true, store: "a render later" },
  ])(
    "gives the focus to Add filter once it comes back, every filter shown, with a store that applies changes $store",
    async ({ later }) => {
      expect.hasAssertions();

      const all = {
        amount: { min: 1 },
        status: "active",
        tags: ["vip"],
      } as const;

      const screen = await setup(all, {}, { later, searchable: false });
      expect(page.getByRole("button", { name: "Add filter" }).elements()).toHaveLength(0);

      await page.getByRole("button", { name: "Remove the Status filter" }).click();
      await expect.element(page.getByRole("button", { name: "Add filter" })).toHaveFocus();
      await screen.unmount();

      await setup(all, {}, { later, searchable: false });
      await page.getByRole("button", { name: "Clear filters" }).click();
      await expect.element(page.getByRole("button", { name: "Add filter" })).toHaveFocus();
    },
  );

  it("gives the focus to Add filter after a removal or a reset, in a toolbar with no search", async () => {
    expect.hasAssertions();

    await setup({ status: "active", tags: ["vip"] }, {}, { searchable: false });

    await page.getByRole("button", { name: "Remove the Status filter" }).click();
    await expect.element(page.getByRole("button", { name: "Add filter" })).toHaveFocus();

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect.element(page.getByRole("button", { name: "Add filter" })).toHaveFocus();
  });

  it("does not bring a filter back open, once it went while its menu was open", async () => {
    expect.hasAssertions();

    await setup({ tags: ["vip"] });

    await page.getByRole("button", { name: "Filter the tags" }).click();
    await expect.element(page.getByRole("menuitemcheckbox", { name: "VIP" })).toBeVisible();
    // Back, while the menu is open: the menu is modal, so the click comes from a script.
    clickBehindMenu("Go back");
    await expect.poll(() => chip("Tags").elements()).toHaveLength(0);
    await page.getByRole("button", { name: "Go forward" }).click();

    await expect.element(chipText("Tags")).toHaveTextContent("Tags:VIP");
    expect(page.getByRole("menu").elements()).toHaveLength(0);
  });

  it("leaves the focus where it is when asked for a search it does not have", async () => {
    expect.hasAssertions();

    await setup({}, {}, { searchable: false });

    await page.getByRole("button", { name: "Search instead" }).click();

    await expect.element(page.getByRole("button", { name: "Search instead" })).toHaveFocus();
  });

  it("focuses the search on demand, as a column header asks", async () => {
    expect.hasAssertions();

    await setup();

    await page.getByRole("button", { name: "Search instead" }).click();

    await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveFocus();
  });

  it("says aloud when a retry of its options fails again", async () => {
    expect.hasAssertions();

    const retry = vi.fn<() => void>();
    const screen = await render(<OwnerToolbar status={{ error: { retry } }} />);
    await openChip("Owner");
    await expect.element(announced()).toHaveTextContent("Could not load the options");

    await screen.rerender(<OwnerToolbar status={{ error: { retry }, loading: true }} />);
    await expect.element(announced()).toHaveTextContent("Loading the options");
    await screen.rerender(<OwnerToolbar status={{ error: { retry } }} />);

    await expect.element(announced()).toHaveTextContent("Could not load the options");
  });
});

describe("the DataTableToolbar Add filter", () => {
  it("lists the filters not shown, and adds the one chosen once the menu has closed, its editor focused", async () => {
    expect.hasAssertions();

    await setup({ status: "active" });

    await page.getByRole("button", { name: "Add filter" }).click();
    await expect.element(page.getByRole("menuitem", { name: "Tags" })).toBeVisible();
    expect(page.getByRole("menuitem", { name: "Status" }).elements()).toHaveLength(0);
    await page.getByRole("menuitem", { name: "Amount" }).click();

    await expect.element(page.getByRole("spinbutton", { name: "Minimum" })).toHaveFocus();
    expect(page.getByRole("menu").elements()).toHaveLength(0);
  });

  it("adds nothing when the menu closes on Escape, and gives the focus back to the button", async () => {
    expect.hasAssertions();

    await setup();
    const trigger = page.getByRole("button", { name: "Add filter" });

    await trigger.click();
    await userEvent.keyboard("{Escape}");

    await expect.element(trigger).toHaveFocus();
    expect(page.getByRole("group", { name: /filter$/u }).elements()).toHaveLength(0);
  });

  it("shows no button when no filter is left to add", async () => {
    expect.hasAssertions();

    await setup({ amount: { min: 1 }, status: "active", tags: ["vip"] });

    await expect.element(chipText("Amount")).toBeVisible();
    expect(page.getByRole("button", { name: "Add filter" }).elements()).toHaveLength(0);
  });
});

describe("the DataTableToolbar chips, with a store that applies changes later", () => {
  it("keeps a chip emptied one tick at a time, its menu open and its focus, before the store applied any", async () => {
    expect.hasAssertions();

    const { last } = await setup({ tags: ["vip", "beta"] }, {}, { later: "held" });
    await openChip("Tags");

    await page.getByRole("menuitemcheckbox", { name: "VIP" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Beta" }).click();
    // The menu is modal, and keeps the focus: the store lands the changes from a script.
    clickBehindMenu("Land the changes");

    await expect.poll(last).toEqual({});
    await expect.element(chipText("Tags")).toHaveTextContent("Tags:Select");
    await expect.element(page.getByRole("menuitemcheckbox", { name: "Beta" })).toHaveFocus();
  });

  it("lets a chip go with its value after a change that changed nothing", async () => {
    expect.hasAssertions();

    await setup({ amount: { min: 1 } });
    await openChip("Amount");
    await page.getByRole("button", { name: "Apply" }).click();

    await page.getByRole("button", { exact: true, name: "Go back" }).click();

    await expect.poll(() => chip("Amount").elements()).toHaveLength(0);
  });
});

describe("the DataTableToolbar search", () => {
  it("keeps a blank typed in the search, though it searches for nothing", async () => {
    expect.hasAssertions();

    const { states } = await setup();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    await page.getByRole("searchbox", { name: "Search" }).fill(" ");
    await vi.advanceTimersByTimeAsync(1000);

    expect(states).toStrictEqual([]);
    await expect.element(page.getByRole("searchbox", { name: "Search" })).toHaveValue(" ");
  });
});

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

function optionBox(name: string) {
  return checkboxBox(page.getByRole("menuitemcheckbox", { name }).element());
}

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
