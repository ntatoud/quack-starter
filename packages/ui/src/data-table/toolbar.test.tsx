import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  DataTableToolbar,
  selectFilter,
  useDataTable,
  useMemoryDataTableStore,
} from "@quack/ui/data-table";
import type { DataTableOptionsStatus } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";
import { elementOf } from "@quack/ui/testing/dom";
import { setup, chip, chipText, openChip, addFilter } from "#/data-table/toolbar-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

/** Clicks a button of the page from a script: a modal menu leaves no pointer through, and keeps the focus. */
function clickBehindMenu(name: string) {
  elementOf(
    HTMLElement,
    page.getByRole("button", { exact: true, includeHidden: true, name }).element(),
  ).click();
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
