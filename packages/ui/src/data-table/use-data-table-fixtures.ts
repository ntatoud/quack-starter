import { vi } from "vite-plus/test";
import { useDataTable } from "@quack/ui/data-table";
import type {
  DataTableController,
  DataTableFilter,
  DataTableStore,
  DataTableValue,
} from "@quack/ui/data-table";
import { renderHook } from "vitest-browser-react";

type State = {
  readonly page?: number;
  readonly size?: number;
  readonly search?: string;
  readonly orderBy?: "name" | "createdAt";
  readonly dir?: "asc" | "desc";
  // `""` as a URL holds it: `?status=`.
  readonly status?: "active" | "invited" | "";
  readonly tags?: readonly string[];
  readonly total?: { readonly min?: number; readonly max?: number };
  readonly ids?: ReadonlySet<string>;
  readonly weights?: ReadonlyMap<string, number>;
  readonly value?: DataTableValue;
  readonly hidden?: readonly string[];
  readonly pinned?: readonly string[];
};

/** The filters `tableOf` gives the table: one for each field of the state that can be filtered. */
interface Filters {
  readonly ids: DataTableFilter<ReadonlySet<string>>;
  readonly status: DataTableFilter<NonNullable<State["status"]>>;
  readonly tags: DataTableFilter<readonly string[]>;
  readonly total: DataTableFilter<NonNullable<State["total"]>>;
  readonly value: DataTableFilter<NonNullable<DataTableValue>>;
  readonly weights: DataTableFilter<ReadonlyMap<string, number>>;
}

type Table = DataTableController<State, Filters>;

const defaults = { column: "name", direction: "asc" } as const;

function statesOf(updates: readonly { state: State }[]): State[] {
  return updates.map((update) => update.state);
}

/** A filter the table reads only for its emptiness: these tests drive the state, not the toolbar. */
function filterOf<Value extends DataTableValue>(
  isEmpty?: (value: Value) => boolean,
): DataTableFilter<Value> {
  return {
    editor: () => null,
    summary: () => null,
    title: "",
    ...(isEmpty !== undefined && { isEmpty }),
  };
}

/** The table of `store`, rendered once more each time `table()` is called, as on every render of a screen. */
async function tableOf(
  store: DataTableStore<State>,
  {
    defaultPageSize,
    statusIsEmpty,
  }: {
    defaultPageSize?: number;
    statusIsEmpty?: (value: NonNullable<State["status"]>) => boolean;
  } = {},
): Promise<() => Promise<Table>> {
  const { result, rerender } = await renderHook(() =>
    useDataTable({
      defaultSorting: defaults,
      store,
      ...(defaultPageSize !== undefined && { defaultPageSize }),
      filters: {
        ids: filterOf<ReadonlySet<string>>(),
        status: filterOf(statusIsEmpty),
        tags: filterOf<readonly string[]>(),
        total: filterOf<NonNullable<State["total"]>>(),
        value: filterOf<NonNullable<DataTableValue>>(),
        weights: filterOf<ReadonlyMap<string, number>>(),
      },
    }),
  );

  return async () => {
    await rerender();

    return result.current;
  };
}

const followLink = vi.fn<() => void>();

/** A store that keeps its state in memory, and the table over it. */
interface MemoryStore {
  readonly arrive: (state: State) => void;
  readonly table: Table;
  readonly updates: { state: State; replace: boolean }[];
}

async function memoryStore(
  initial: State,
  {
    addresses = true,
    ...tableOptions
  }: { addresses?: boolean } & NonNullable<Parameters<typeof tableOf>[1]> = {},
): Promise<MemoryStore> {
  const updates: { state: State; replace: boolean }[] = [];
  let current = initial;

  const store: DataTableStore<State> = {
    get state() {
      return current;
    },
    update: (change, options) => {
      current = change(current);
      updates.push({ replace: options?.replace ?? false, state: current });
    },
    ...(addresses && {
      link: (next: (state: State) => State) => ({
        href: JSON.stringify(next(initial)),
        onClick: followLink,
      }),
    }),
  };

  const table = await (await tableOf(store, tableOptions))();

  return {
    /** Another state arrives from outside, as on Back. */
    arrive: (state: State) => {
      current = state;
    },
    table,
    updates,
  };
}

export { defaults, statesOf, tableOf, memoryStore };

export type { State, MemoryStore, Table, Filters };
