import type { KeyboardEvent, MouseEvent, ReactElement } from "react";
import { tableFeatures } from "@tanstack/react-table";
import type { ColumnDef, ReactTable, RowData } from "@tanstack/react-table";
import { isNumber } from "#/lib/guards.ts";
import { selectColumnId } from "#/data-table/lib/use-pin-layout.ts";
import type { Pin } from "#/data-table/lib/use-pin-layout.ts";
import type { RowLinkProps } from "#/data-table/lib/row-link.ts";
import type {
  DataTableFilterKey,
  DataTableSorting,
  DataTableStateValue,
  SortDirection,
} from "#/data-table/lib/state.ts";
import { SelectHeader, SelectCell } from "#/data-table/lib/select-cells.tsx";

const features = tableFeatures({});

const ariaSort = { asc: "ascending", desc: "descending" } as const;

type AnyColumn<TData extends RowData> = DataTableColumn<TData> | ColumnDefOf<TData>;

function isTitled<TData extends RowData>(
  column: AnyColumn<TData>,
): column is DataTableTitledColumn<TData> {
  return "title" in column;
}

function isGroup<TData extends RowData>(
  column: DataTableColumn<TData>,
): column is DataTableColumnGroup<TData> {
  return isTitled(column) && "columns" in column && Array.isArray(column.columns);
}

/** The columns but the hidden ones, and a group whose columns are all hidden. */
function visibleColumns<TData extends RowData>(
  columns: readonly DataTableColumn<TData>[],
  hidden: ReadonlySet<string>,
): readonly DataTableColumn<TData>[] {
  return columns.flatMap((column): readonly DataTableColumn<TData>[] => {
    // Only a column with a title hides: the menu of columns lists no other, so nothing would bring it back.
    if (!isGroup(column)) return isTitled(column) && hidden.has(column.id) ? [] : [column];
    const kept = visibleColumns(column.columns, hidden);

    return kept.length === 0 ? [] : [{ ...column, columns: kept }];
  });
}

function hasTitledLeaf<TData extends RowData>(columns: readonly DataTableColumn<TData>[]): boolean {
  return columns.some((column) =>
    isGroup(column) ? hasTitledLeaf(column.columns) : isTitled(column),
  );
}

function placementOf<TData extends RowData>(column: ColumnDefOf<TData>): ColumnLayout {
  return {
    ...("align" in column && column.align === "end" && { align: "end" as const }),
    ...("sticky" in column && column.sticky === "end" && { sticky: "end" as const }),
  };
}

function sizingOf<TData extends RowData>(column: ColumnDefOf<TData>): ColumnLayout {
  return {
    ...("shrink" in column && column.shrink === true && { shrink: true }),
    ...("size" in column && isNumber(column.size) && { size: column.size }),
  };
}

/** What `layoutOf` reads from a column: the defaults filled in. */
interface ResolvedLayout {
  readonly align: "start" | "end";
  readonly shrink: boolean;
  readonly size: number | undefined;
  readonly sticky: "end" | false;
}

/** The layout a column asks for: read from its definition, which TanStack hands back as it was given. */
function layoutOf<TData extends RowData>(column: ColumnDefOf<TData>, id: string): ResolvedLayout {
  const layout: ColumnLayout = { ...placementOf(column), ...sizingOf(column) };

  return {
    align: layout.align ?? "start",
    shrink: layout.shrink === true || id === selectColumnId,
    size: layout.size,
    sticky: layout.sticky === "end" && ("end" as const),
  };
}

function selectColumn<TData extends RowData>(): ColumnDefOf<TData> {
  return {
    cell: SelectCell,
    header: SelectHeader,
    id: selectColumnId,
  };
}

function definitionOf<TData extends RowData>(column: DataTableColumn<TData>): ColumnDefOf<TData> {
  if (isGroup(column))
    return {
      ...column,
      columns: column.columns.map(definitionOf),
      header: column.title,
    };

  return isTitled(column) ? { ...column, header: column.title } : column;
}

/** The title of the column `id`, among groups too. */
function titleOf<TData extends RowData>(
  columns: readonly DataTableColumn<TData>[],
  id: string,
): string | undefined {
  for (const column of columns) {
    if (isGroup(column)) {
      const inner = titleOf(column.columns, id);

      if (inner !== undefined) return inner;
    } else if (column.id === id && isTitled(column)) return column.title;
  }

  return undefined;
}

function hasStickyEndColumn<TData extends RowData>(
  table: ReactTable<typeof features, TData>,
): boolean {
  return table
    .getAllLeafColumns()
    .some((column) => layoutOf(column.columnDef, column.id).sticky === "end");
}

/** What a cell or a header held at an edge takes. */
interface HeldProps {
  readonly pinEdge: boolean;
  readonly sticky: ResolvedLayout["sticky"] | "start";
}

function heldProps(pin: Pin | undefined, sticky: ResolvedLayout["sticky"]): HeldProps {
  return {
    pinEdge: pin?.edge ?? false,
    sticky: pin === undefined ? sticky : ("start" as const),
  };
}

function idsOf(key: string): string[] {
  return key === "" ? [] : key.split("\n");
}

type ColumnDefOf<TData extends RowData> = ColumnDef<
  typeof features,
  TData,
  // The columns of one table hold values of different types.
  any
>;

// `ColumnDef` is a union of the accessor and display columns: omit from each, not from what they share.
type OmitEach<Union, Key extends PropertyKey> = Union extends unknown ? Omit<Union, Key> : never;

/** What the headers of a table read from it, which `useDataTable` answers. */
interface DataTableHeaders<Sort extends string = string, FilterKey extends string = string> {
  readonly sorting: DataTableSorting<Sort>;
  readonly sortHeader: (column: Sort) => {
    sorted: SortDirection | undefined;
    onSort: (direction: SortDirection) => void;
  };
  readonly openFilter: (key: FilterKey | "search") => void;
  /** Whether a header can offer `target` as its filter: the search only while the toolbar shows one. */
  readonly canFilter?: (target: FilterKey | "search") => boolean;
  readonly hiddenColumns?: readonly string[];
  /** The ids of the columns pinned at the start of the rows, in order. */
  readonly pinnedColumns?: readonly string[];
  /** Changes whenever other rows show (a page, a sorting, a search): the rows scroll back to the top. */
  readonly rowsKey?: string;
}

/** How a column sits in its row, whether its header is built by the table or not. */
interface ColumnLayout {
  /** `'end'`: the column stays at the end of the row while the others scroll, as narrow as its content. */
  readonly sticky?: "end";
  /** `true`: the column is as narrow as its content, such as the actions of a row. */
  readonly shrink?: boolean;
  /** `'end'`: the header and cells sit at the end, for numbers and amounts, in tabular figures. */
  readonly align?: "start" | "end";
  /**
   * The width of the column, in pixels, at least: rows narrower keep it from one page to the next; a value wider than
   * it widens the column, as cells do not wrap.
   */
  readonly size?: number;
}

/**
 * A column whose header the table builds from its `title`: sorted by its `id` when `sortable`, which must then be a
 * column the state sorts by, and with a shortcut to the filter `filter`, a filter of the table or `"search"`.
 */
type DataTableTitledColumn<
  TData extends RowData,
  Sort extends string = string,
  FilterKey extends string = string,
> = OmitEach<ColumnDefOf<TData>, "header" | "id" | "columns"> & {
  readonly title: string;
  readonly filter?: FilterKey | "search";
  readonly columns?: never;
} & ColumnLayout &
  (
    | { readonly id: Sort; readonly sortable: true }
    | { readonly id: string; readonly sortable?: false }
  );

/**
 * Columns under one header, which spans them: a column split in two, or more. Its header sorts nothing, and may
 * hold a shortcut to the filter `filter`.
 */
interface DataTableColumnGroup<
  TData extends RowData,
  Sort extends string = string,
  FilterKey extends string = string,
> {
  readonly id: string;
  readonly title: string;
  readonly columns: readonly DataTableColumn<TData, Sort, FilterKey>[];
  readonly sortable?: never;
  readonly filter?: FilterKey | "search";
}

/** A column: titled, its header built by the table, with a `header` of its own, or a group of columns. */
type DataTableColumn<
  TData extends RowData,
  Sort extends string = string,
  FilterKey extends string = string,
> =
  | DataTableTitledColumn<TData, Sort, FilterKey>
  | DataTableColumnGroup<TData, Sort, FilterKey>
  | (OmitEach<ColumnDefOf<TData>, "columns"> & {
      readonly columns?: never;
      readonly title?: never;
      readonly sortable?: never;
      readonly filter?: never;
    } & ColumnLayout);

/**
 * The columns of a table over the state `State`: sorted by the columns it sorts by, filtered by its filters. A table
 * with a filter for only some fields of its state names them in `FilterKey`.
 */
type DataTableColumnFor<
  TData extends RowData,
  State extends DataTableStateValue,
  FilterKey extends DataTableFilterKey<State> = DataTableFilterKey<State>,
> = DataTableColumn<TData, NonNullable<State["orderBy"]>, FilterKey>;

type RowClickEvent = MouseEvent<HTMLTableRowElement> | KeyboardEvent<HTMLTableRowElement>;

type RowLink<TData> = (row: TData, props: RowLinkProps) => ReactElement;

export {
  features,
  ariaSort,
  isTitled,
  isGroup,
  visibleColumns,
  hasTitledLeaf,
  layoutOf,
  selectColumn,
  definitionOf,
  titleOf,
  hasStickyEndColumn,
  heldProps,
  idsOf,
};

export type {
  DataTableHeaders,
  DataTableTitledColumn,
  DataTableColumn,
  DataTableColumnFor,
  RowClickEvent,
  RowLink,
  HeldProps,
  ResolvedLayout,
  AnyColumn,
  ColumnDefOf,
  ColumnLayout,
  DataTableColumnGroup,
  OmitEach,
};
