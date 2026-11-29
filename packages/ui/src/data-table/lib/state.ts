import type { MouseEvent } from "react";
import { isFunction } from "#/lib/guards.ts";

function without<State extends DataTableStateValue>(
  state: State,
  ...keys: readonly string[]
): State {
  const kept = { ...state };

  for (const key of keys) Reflect.deleteProperty(kept, key);

  return kept;
}

function isPlainObject(
  value: DataTableValue,
): value is { readonly [field: string]: DataTableValue } {
  // `Object(value) === value` holds for any object and no primitive, `null` included.
  if (Object(value) !== value) return false;
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

// The same state gives the same text, whatever the order of its keys and with its empty keys left out: a router
// hands the state back in the order of its schema. A `Set` or a `Map` counts by what it holds.
function fingerprint(value: DataTableValue): string {
  return JSON.stringify(value, (_key, inner: DataTableValue) => {
    if (inner instanceof Set)
      return { set: [...inner].map((item: DataTableValue) => fingerprint(item)).sort() };

    if (inner instanceof Map) return { map: [...inner].map((entry) => fingerprint(entry)).sort() };

    return isPlainObject(inner)
      ? Object.fromEntries(
          Object.entries(inner).sort(([first], [second]) => first.localeCompare(second)),
        )
      : inner;
  });
}

type HistoryEntry = NonNullable<DataTableHistory["current"]>;

function withField<State extends DataTableStateValue>(
  state: State,
  key: string,
  value: DataTableValue,
): State {
  if (value === undefined) return without(state, key);

  return { ...state, [key]: value };
}

// `id` in the list of ids when `on`, out of it otherwise; an empty list is no list.
function toggled(
  list: readonly string[] | undefined,
  id: string,
  on: boolean,
): string[] | undefined {
  const next = (list ?? []).filter((other) => other !== id);

  if (on) next.push(id);

  if (next.length === 0) return undefined;

  return next;
}

// A column sorted by is a column shown: one hidden would sort rows by an order nothing shows.
function shownForSort<State extends DataTableStateValue>(state: State, column: string): State {
  return withField(state, "hidden", toggled(state.hidden, column, false));
}

// A column hidden is unpinned: its pin would come back with it unasked.
function unpinnedWith<State extends DataTableStateValue>(
  state: State,
  id: string,
  visible: boolean,
): State {
  if (visible) return state;

  return withField(state, "pinned", toggled(state.pinned, id, false));
}

// Rows sorted by a column out of sight show no order: hiding it goes back to the default sorting, from the first page
// as any other sorting does. (Hiding the default column itself keeps it: the rows need some order.)
function withoutSortedBy<State extends DataTableStateValue>(
  state: State,
  id: string,
  defaultColumn: string,
): State {
  if (state.orderBy !== id || id === defaultColumn) return state;

  return without(state, "orderBy", "dir", "page");
}

// A URL may sort by a column it also hides: rows in an order nothing shows take the default sorting instead.
function resolveSorting<State extends DataTableStateValue>(
  state: State,
  defaultSorting: DataTableSorting<Column<State>>,
) {
  const hidden =
    state.orderBy !== undefined &&
    state.orderBy !== defaultSorting.column &&
    (state.hidden ?? []).includes(state.orderBy);

  const sorting: DataTableSorting<Column<State>> = hidden
    ? defaultSorting
    : {
        column: state.orderBy ?? defaultSorting.column,
        direction: state.dir ?? defaultSorting.direction,
      };

  return { hidden, sorting };
}

function pending(entry: Readonly<HistoryEntry> | null, found: string): boolean {
  return entry !== null && !entry.landed && entry.from === found;
}

// The last change, when this one is one more of its run: the same field, from the state it left (or still on its way
// there). A run that comes back to where it started (a search typed, then cleared) pushes: Back then brings back what
// was cleared, rather than doing nothing.
function runOf(
  entry: Readonly<HistoryEntry> | null,
  { field, found, left }: { readonly field: string; readonly found: string; readonly left: string },
): Readonly<HistoryEntry> | undefined {
  if (
    entry?.field === field &&
    (entry.state === found || pending(entry, found)) &&
    left !== entry.origin
  )
    return entry;

  return undefined;
}

export type SortDirection = "asc" | "desc";

/** The column the rows are sorted by, and in which direction. */
export interface DataTableSorting<SortColumn extends string = string> {
  readonly column: SortColumn;
  readonly direction: SortDirection;
}

/**
 * The fields every table has: its page, the text searched, its sorting by one of `SortColumn`, and its hidden
 * columns. A table's state is these and its filters, in one flat object, as a URL holds them: write the filters as
 * a type of their own, `DataTableBaseState<Column> & Filters`. A key left out takes its default.
 */
export type DataTableBaseState<SortColumn extends string = string> = {
  readonly page?: number | undefined;
  /** How many rows a page holds. Left out: the table's `defaultPageSize`. */
  readonly size?: number | undefined;
  readonly search?: string | undefined;
  readonly orderBy?: SortColumn | undefined;
  readonly dir?: SortDirection | undefined;
  /** The ids of the columns hidden. */
  readonly hidden?: readonly string[] | undefined;
  /** The ids of the columns pinned at the start of the rows, in the order they were pinned. */
  readonly pinned?: readonly string[] | undefined;
};

/** Data, as a URL holds it: text, numbers, booleans, dates, arrays, plain objects, sets and maps. */
export type DataTableValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Date
  | readonly DataTableValue[]
  | ReadonlySet<DataTableValue>
  | ReadonlyMap<DataTableValue, DataTableValue>
  | { readonly [field: string]: DataTableValue };

/** Any state of a table: its base fields and its filters, whose values are data. */
export type DataTableStateValue = DataTableBaseState & { readonly [field: string]: DataTableValue };

/** The fields of a state that hold its filters: every field but the page, the search, the sorting, and the columns hidden or pinned. */
export type DataTableFilterKey<State extends DataTableStateValue> = Exclude<
  keyof State,
  keyof DataTableBaseState
> &
  string;

/** The `href` and `onClick` of an `<a>` that leads to another state of the table, without leaving the app. */
export interface DataTableLink {
  readonly href: string;
  readonly onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * Where the state of a table lives, which the app provides through an adapter: memory, the URL through a router.
 * `update` changes it; `link`, for a store that has addresses, links to the state that `next` makes of it, and
 * the pages of the table are then links rather than buttons.
 */
export interface DataTableStore<State extends DataTableStateValue> {
  readonly state: State;
  readonly update: (
    next: (state: State) => State,
    options?: { readonly replace?: boolean },
  ) => void;
  readonly link?: ((next: (state: State) => State) => DataTableLink) | undefined;
}

/**
 * The last field the table changed, the whole state it left, and the state it found: while a router still loads the
 * state asked for, the store holds the one before.
 */
export interface DataTableHistory {
  current: {
    field: string;
    state: string;
    from: string;
    /** The state before the run of changes to this field began. */
    origin: string;
    /** Whether the store has held `state` since: then finding `from` again is Back, not a change on its way. */
    landed: boolean;
  } | null;
}

export type Column<State extends DataTableStateValue> = NonNullable<State["orderBy"]>;

/** A filter's new value, or a function of its current one. `undefined` empties it. */
export type DataTableFilterUpdate<Value> =
  | Value
  | undefined
  | ((current: Value | undefined) => Value | undefined);

/**
 * Empty: nothing, `""`, `[]`, an empty set or map, or a plain object whose fields are all empty, such as a range
 * with neither end. A `Date` or any other instance is a value.
 */
export function isEmptyValue(value: DataTableValue): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    ((value instanceof Set || value instanceof Map) && value.size === 0) ||
    (isPlainObject(value) && Object.values(value).every((item) => isEmptyValue(item)))
  );
}

export interface DataTableStateResult<TState extends DataTableStateValue> {
  /**
   * Sets a filter, or empties it with `undefined`. Given a function, it computes the value from the current one, as
   * the store holds it once earlier changes land: two ticks in a row both count.
   */
  readonly filter: <Key extends DataTableFilterKey<TState>>(
    key: Key,
    value?: DataTableFilterUpdate<TState[Key]>,
    /** Called with the value the store wrote, once it applies the change: maybe not the one `store.state` gives. */
    onResolved?: (value: TState[Key] | undefined) => void,
  ) => void;
  /**
   * Changes with the search or a filter, and only with them, not the page, the sorting or the hidden columns: give
   * it to `useDataTableSelection` as `resetOn` to clear the selection when the rows that match change.
   */
  readonly filtersKey: string;
  readonly goToPage: (page: number, options?: { readonly replace?: boolean }) => void;
  /** The ids of the columns hidden, for the `table` of `DataTable`. */
  readonly hiddenColumns: readonly string[];
  /** Whether the search or a filter narrows the rows. */
  readonly isFiltered: boolean;
  readonly page: number;
  /** `undefined` when the store has no addresses: offer `goToPage` instead. */
  readonly pageLink: (page: number) => DataTableLink | undefined;
  /** How many rows a page holds: slice the rows, or ask the API, with it. */
  readonly pageSize: number;
  /** The ids of the columns pinned at the start, in order, for the `table` of `DataTable`. */
  readonly pinnedColumns: readonly string[];
  /** Clears the search and every filter, and keeps the sorting. */
  readonly reset: () => void;
  /** Changes whenever other rows show: another page, size, sorting, search or filter. */
  readonly rowsKey: string;
  readonly searchText: (text: string) => void;
  /**
   * Pins a column at the start of the rows, after those pinned before it, or unpins it: it stays while the others
   * scroll. A column pinned shows. Pins in a row make one history entry.
   */
  readonly setColumnPinned: (id: string, pinned: boolean) => void;
  /** Shows or hides a column, on the page it is on: the rows stay the same. */
  // Columns shown or hidden in a row make one history entry, as the ticks of a filter.
  readonly setColumnVisible: (id: string, visible: boolean) => void;
  /**
   * Changes how many rows a page holds, and goes back to the first page: the rows of page 3 at another size are
   * other rows. The default size leaves the state.
   */
  readonly setPageSize: (size: number) => void;
  readonly sort: (sorting: DataTableSorting<Column<TState>>) => void;
  /** The `sorted` and `onSort` of the `DataTableColumnHeader` of a column. */
  readonly sortHeader: (column: Column<TState>) => {
    readonly onSort: (direction: SortDirection) => void;
    readonly sorted: SortDirection | undefined;
  };
  readonly sorting: DataTableSorting<Column<TState>>;
  /** What the rows shown depend on: the query to the API, or the filtering in memory. */
  readonly state: TState;
}

/**
 * What a table does to its state. Any change of the rows shown starts again from the first page, and a value left
 * empty or at its default leaves the state, so the table writes one form per state (a URL typed by hand may hold
 * another, which reads the same).
 *
 * Changes in a row to the same field, typing a search or ticking the options of one filter, make one history entry:
 * the first pushes, the next replace it. A change that finds the state no longer as the last one left it (after
 * Back, a link, any other navigation) pushes, and one that changes nothing does not happen.
 */
export function dataTableState<State extends DataTableStateValue>(
  store: DataTableStore<State>,
  defaultSorting: DataTableSorting<Column<State>>,
  {
    filterKeys = [],
    isEmpty = (_key, value) => isEmptyValue(value),
    history = { current: null },
    defaultPageSize = 10,
  }: {
    filterKeys?: readonly DataTableFilterKey<State>[];
    /** How many rows a page holds while the state does not say. */
    defaultPageSize?: number;
    isEmpty?: (key: DataTableFilterKey<State>, value: DataTableValue) => boolean;
    history?: DataTableHistory;
  } = {},
): DataTableStateResult<State> {
  // The fields of the table only: a router hands `next` the search of the whole route, a child route's keys
  // included, which the table's own search lacks.
  const ownKeys = new Set<string>([
    "page",
    "size",
    "search",
    "orderBy",
    "dir",
    "hidden",
    "pinned",
    ...filterKeys,
  ]);

  function fingerprintOwn(state: State): string {
    return fingerprint(
      Object.fromEntries(Object.entries(state).filter(([key]) => ownKeys.has(key))),
    );
  }

  // The store has caught up with the last change once it holds the state that change left: read on every render,
  // and on every change, since a store may apply one before the next render.
  function arrived(): string {
    const found = fingerprintOwn(store.state);

    if (history.current?.state === found) history.current.landed = true;

    return found;
  }

  arrived();

  const { sorting, hidden: sortedHidden } = resolveSorting(store.state, defaultSorting);

  // `valueOf` reads the state the store hands to `change`, not `store.state`: a router may still hold an older one
  // while it loads the last, and a second change in that time builds on the first rather than losing it.
  function set<Field extends keyof State & string>(
    field: Field,
    {
      change,
      onResolved,
      valueOf,
    }: {
      readonly change: (state: State) => State;
      readonly onResolved?: ((value: State[Field] | undefined) => void) | undefined;
      readonly valueOf: (state: State) => DataTableValue;
    },
  ): void {
    const found = arrived();
    const current = store.state[field];
    const waiting = pending(history.current, found);

    if (!waiting && fingerprint(valueOf(store.state) ?? null) === fingerprint(current ?? null)) {
      onResolved?.(current);

      return;
    }

    const left = fingerprintOwn(change(store.state));
    const run = runOf(history.current, { field, found, left });
    const entry = { field, from: found, landed: false, origin: run?.origin ?? found, state: left };
    history.current = entry;
    // The store applies `change` to the state it holds, which may be newer than `store.state`: the entry records what
    // it left, so the store is seen to land it.
    store.update(
      (state) => {
        const result = change(state);
        entry.state = fingerprintOwn(result);

        // After the store's update, which may run while React renders: the callback may set state.
        if (onResolved !== undefined) {
          const value = result[field];
          queueMicrotask(() => {
            onResolved(value);
          });
        }

        return result;
      },
      { replace: run !== undefined },
    );
    // A store that applies a change at once, as memory, has landed it.
    arrived();
  }

  function push(change: (state: State) => State): void {
    history.current = null;
    store.update(change);
  }

  function sort({ column, direction }: DataTableSorting<Column<State>>): void {
    push((state) => {
      const shown = shownForSort(state, column);

      return column === defaultSorting.column && direction === defaultSorting.direction
        ? without(shown, "page", "orderBy", "dir")
        : { ...without(shown, "page"), dir: direction, orderBy: column };
    });
  }

  function onPage(page: number) {
    return (state: State) => (page === 1 ? without(state, "page") : { ...state, page });
  }

  // An empty filter counts as none, whatever its form in the URL (`[]`, `""`, left out).
  function filterValueOf(key: DataTableFilterKey<State>): DataTableValue {
    const value = store.state[key];

    if (value === undefined || isEmpty(key, value)) return undefined;

    return value;
  }

  const filterValues = filterKeys.map((key) => filterValueOf(key) ?? null);

  const isFiltered =
    (store.state.search ?? "") !== "" || filterKeys.some((key) => filterValueOf(key) !== undefined);

  return {
    filter: <Key extends DataTableFilterKey<State>>(
      key: Key,
      value?: DataTableFilterUpdate<State[Key]>,
      onResolved?: (value: State[Key] | undefined) => void,
    ) => {
      function valueOf(state: State): State[Key] | undefined {
        const next = isFunction(value) ? value(state[key]) : value;

        return next === undefined || isEmpty(key, next) ? undefined : next;
      }

      set(key, {
        change: (state) => withField(without(state, "page"), key, valueOf(state)),
        onResolved,
        valueOf,
      });
    },
    filtersKey: fingerprint([store.state.search ?? null, ...filterValues]),
    goToPage: (page: number, options?: { readonly replace?: boolean }) => {
      if (options?.replace === true) {
        history.current = null;
        store.update(onPage(page), { replace: true });
      } else push(onPage(page));
    },
    hiddenColumns: store.state.hidden ?? [],
    isFiltered,
    page: store.state.page ?? 1,
    pageLink: (page: number): DataTableLink | undefined => store.link?.(onPage(page)),
    pageSize: store.state.size ?? defaultPageSize,
    pinnedColumns: store.state.pinned ?? [],
    reset: () => {
      push((state) => without(state, "page", "search", ...filterKeys));
    },
    rowsKey: fingerprint([
      store.state.page ?? 1,
      store.state.size ?? defaultPageSize,
      sorting.column,
      sorting.direction,
      store.state.search ?? null,
      ...filterValues,
    ]),
    searchText: (text: string) => {
      set("search", {
        change: (state) =>
          withField(without(state, "page"), "search", text === "" ? undefined : text),
        valueOf: () => (text === "" ? undefined : text),
      });
    },
    setColumnPinned: (id: string, pinned: boolean) => {
      function pinnedOf(state: State): string[] | undefined {
        return toggled(state.pinned, id, pinned);
      }

      set("pinned", {
        change: (state) =>
          withField(pinned ? shownForSort(state, id) : state, "pinned", pinnedOf(state)),
        valueOf: pinnedOf,
      });
    },
    setColumnVisible: (id: string, visible: boolean) => {
      function hiddenOf(state: State): string[] | undefined {
        return toggled(state.hidden, id, !visible);
      }

      set("hidden", {
        change: (state) =>
          withField(
            unpinnedWith(withoutSortedBy(state, id, defaultSorting.column), id, visible),
            "hidden",
            hiddenOf(state),
          ),
        valueOf: hiddenOf,
      });
    },
    setPageSize: (size: number) => {
      push((state) =>
        size === defaultPageSize
          ? without(state, "page", "size")
          : { ...without(state, "page"), size },
      );
    },
    sort,
    sortHeader: (column: Column<State>) => ({
      onSort: (direction: SortDirection) => {
        sort({ column, direction });
      },
      sorted: sorting.column === column ? sorting.direction : undefined,
    }),
    sorting,
    state: sortedHidden ? without(store.state, "orderBy", "dir") : store.state,
  };
}
