import { useState } from "react";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import {
  DataTableFilterPopover,
  DataTableToolbar,
  multiSelectFilter,
  selectFilter,
  useDataTable,
} from "@quack/ui/data-table";
import type { DataTableFilter, DataTableOptionsStatus, DataTableStore } from "@quack/ui/data-table";
import { render } from "vitest-browser-react";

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

/** What `setup` renders: the states the toolbar went through, and how to end it. */
interface ToolbarHarness {
  readonly last: () => State | undefined;
  readonly states: State[];
  readonly unmount: () => Promise<void>;
}

async function setup(
  initial: State = {},
  status: DataTableOptionsStatus = {},
  // A router applies a change a render later than the toolbar's own state; `'held'` holds the changes until "Land the
  // changes" is clicked, as a slow router would.
  { later = false, searchable = true }: { later?: boolean | "held"; searchable?: boolean } = {},
): Promise<ToolbarHarness> {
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

function chip(title: string): Locator {
  return page.getByRole("group", { name: `${title} filter` });
}

/** What the chip shows: its button, without what its live region says. */
function chipText(title: string): Locator {
  return chip(title).getByRole("button").first();
}

async function openChip(title: string): Promise<void> {
  await chipText(title).click();
}

async function addFilter(title: string): Promise<void> {
  await page.getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("menuitem", { name: title }).click();
}

export { minimumFilter, setup, chip, chipText, openChip, addFilter };

export type { State, ToolbarHarness, Range };
