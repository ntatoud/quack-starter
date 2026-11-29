import type { ComponentProps, ReactElement, ReactNode, RefCallback, RefObject } from "react";
import type { ReactTable, Row, RowData } from "@tanstack/react-table";
import { cn } from "cn";
import type { RowSelectionRow as RowOfSelection } from "#/data-table/lib/row-selection.ts";
import type { DataTableSelection } from "#/data-table/lib/selection.tsx";
import { features, hasStickyEndColumn } from "#/data-table/lib/columns.tsx";
import type {
  DataTableHeaders,
  DataTableColumn,
  RowClickEvent,
  RowLink,
} from "#/data-table/lib/columns.tsx";
import {
  TableRoot,
  TableRows,
  TableScroll,
  LiveRegions,
  TableFooter,
  TableGrid,
  RowsHint,
} from "#/data-table/lib/table-frame.tsx";
import { ViewContext, useRowsView, useSize } from "#/data-table/lib/grid-view.ts";
import type { RowClick, View } from "#/data-table/lib/grid-view.ts";
import type { Virtualizer } from "@tanstack/react-virtual";
import { HeaderRows } from "#/data-table/lib/header.tsx";
import { DataTableRow } from "#/data-table/lib/rows.tsx";
import { useRef } from "react";
import { useTable } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEmptySlot } from "#/data-table/lib/use-empty-slot.ts";
import { usePinLayout } from "#/data-table/lib/use-pin-layout.ts";
import {
  useColumnDefinitions,
  useSelectionRows,
  useSortAnnouncement,
} from "#/data-table/lib/grid-hooks.ts";

function useRowVirtualizer(
  virtual: { readonly rowHeight: number; readonly overscan?: number } | undefined,
  {
    rowCount,
    viewport,
    headerHeight,
  }: {
    rowCount: number;
    viewport: RefObject<HTMLDivElement | null>;
    headerHeight: number;
  },
): Virtualizer<HTMLDivElement, Element> {
  // oxlint-disable-next-line react/incompatible-library -- the hooks that read the virtualizer opt out of the compiler
  return useVirtualizer({
    count: rowCount,
    enabled: virtual !== undefined,
    estimateSize: () => virtual?.rowHeight ?? 0,
    getScrollElement: () => viewport.current,
    overscan: virtual?.overscan ?? 8,
    // The sticky header covers the top of the viewport: a row scrolled to lands below it.
    scrollPaddingStart: headerHeight,
  });
}

/** What `useGrid` answers: the model of the table, the sizes it measures, and the messages it says. */
interface Grid<TData extends RowData> {
  readonly columnCount: number;
  readonly emptyMessage: string;
  readonly hasStickyEnd: boolean;
  readonly head: RefObject<HTMLTableSectionElement | null>;
  readonly heldEdges: ReturnType<typeof usePinLayout>["heldEdges"];
  readonly items: ReturnType<ReturnType<typeof useRowVirtualizer>["getVirtualItems"]>;
  readonly keepFocusInTable: RefCallback<HTMLDivElement>;
  readonly rows: readonly Row<typeof features, TData>[];
  readonly selectionRows: readonly RowOfSelection[] | null;
  readonly size: { height: number; width: number };
  readonly sortMessage: string;
  readonly table: ReactTable<typeof features, TData>;
  readonly totalSize: number;
  readonly view: View;
  readonly viewport: RefObject<HTMLDivElement | null>;
}

// The hooks of the table, in the order each needs the one before: its model, the sizes it measures, and the messages
// it says.
function useGrid<TData extends RowData>({
  headers,
  columns,
  data,
  getRowId,
  selection,
  virtual,
  rowLink,
  onRowClick,
  empty,
}: {
  headers: DataTableHeaders | undefined;
  columns: readonly DataTableColumn<TData>[];
  data: readonly TData[];
  getRowId: ((row: TData) => string) | undefined;
  selection: DataTableSelection<TData> | undefined;
  virtual: { readonly rowHeight: number; readonly overscan?: number } | undefined;
  rowLink: RowLink<TData> | undefined;
  onRowClick: RowClick<TData> | undefined;
  empty: ReactNode;
}): Grid<TData> {
  // The virtualizer changes inside and keeps its identity: memoized by it, its rows would never change. The table is
  // a new object whenever its options or its state change.
  "use no memo";

  const selectable = selection !== undefined;
  const { definitions, pinned } = useColumnDefinitions(columns, headers, selectable);

  const table = useTable<typeof features, TData>({
    columns: definitions,
    data,
    features,
    ...(getRowId && { getRowId }),
  });

  const { rows } = table.getRowModel();
  const selectionRows = useSelectionRows(rows, selection);
  const hasStickyEnd = hasStickyEndColumn(table);
  const viewport = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLTableSectionElement>(null);
  const size = useSize(viewport, head);
  const { pins, heldEdges } = usePinLayout({ hasStickyEnd, head, pinned, selectable });

  const virtualizer = useRowVirtualizer(virtual, {
    headerHeight: size.height,
    rowCount: rows.length,
    viewport,
  });

  const sortMessage = useSortAnnouncement(columns, headers?.sorting);

  const emptySlot = useEmptySlot({ empty, rowCount: rows.length, viewport });

  const view = useRowsView<TData>({
    headerHeight: size.height,
    headers,
    onRowClick,
    pins,
    rowLink,
    selectable,
    table,
    viewport,
    virtualizer,
  });

  return {
    columnCount: table.getAllLeafColumns().length,
    emptyMessage: emptySlot.message,
    hasStickyEnd,
    head,
    heldEdges,
    items: virtualizer.getVirtualItems(),
    keepFocusInTable: emptySlot.keepFocusInTable,
    rows,
    selectionRows,
    size,
    sortMessage,
    table,
    totalSize: virtualizer.getTotalSize(),
    view,
    viewport,
  };
}

function scoped(prefix: string, label: string | undefined) {
  return label === undefined ? undefined : `${prefix} ${label}`;
}

function rootSelection<TData extends RowData>(
  selection: DataTableSelection<TData> | undefined,
  rows: readonly RowOfSelection[] | null,
  allRows: boolean,
) {
  return selection !== undefined && rows !== null
    ? {
        selection: {
          allRows,
          onSelectedChange: selection.onSelectedChange,
          rows,
          selected: selection.selected,
        },
      }
    : {};
}

export function DataTable<
  TData extends RowData,
  Sort extends string = string,
  FilterKey extends string = string,
>({
  table: headers,
  columns,
  data,
  empty,
  footer,
  getRowId,
  label,
  virtual,
  onRowClick,
  rowLink,
  selection,
  busy = false,
  className,
  ...props
}: {
  /** What `useDataTable` answers: the headers sort and filter through it, and tell assistive tech the sorting. */
  table?: DataTableHeaders<Sort, FilterKey>;
  /** Declared outside the component, or memoized: new columns on every render rebuild the table every time. */
  columns: readonly DataTableColumn<TData, NoInfer<Sort>, NoInfer<FilterKey>>[];
  data: readonly TData[];
  /** What the body shows with no row: `DataTableEmptyState`, `DataTableLoadingState`, `DataTableErrorState`. */
  empty?: ReactNode;
  footer?: ReactNode;
  /** The accessible name of the table, which tells it from another one on the page. */
  label?: string;
  /**
   * Renders only the rows in view, and a few around them, for a table of thousands of rows that does not page. Its
   * parent must bound its height. `rowHeight` is the height, in pixels, a row is taken to have until it is measured.
   */
  virtual?: { readonly rowHeight: number; readonly overscan?: number };
  /**
   * Makes each row open something (a dialog, a page) on a click anywhere in it, but on its own buttons, links and
   * menus, which keep their action. The rows themselves are one stop of the Tab key, their own controls keep theirs:
   * the arrow keys move between rows, and Enter opens one. The event tells a click with a modifier, to open a new tab.
   */
  onRowClick?: (row: TData, event: RowClickEvent) => void;
  /**
   * Makes each row a link, in place of `onRowClick`: the element it answers, such as a router's `<Link>` given the props
   * it receives to spread, covers every
   * cell but the checkbox's, so a click anywhere in the row follows it as a link does (a new tab with a modifier or
   * the middle button, from its menu). Its accessible name names the row: only the first cell's is read, the others
   * are hidden from assistive tech. The rows take the focus and the arrow keys as with `onRowClick`; Enter follows the
   * link. The text of a row cannot be selected.
   */
  rowLink?: RowLink<TData>;
  /** True while other rows load: the rows shown fade, and assistive tech hears the table is busy. */
  busy?: boolean;
} & (
  | {
      /**
       * Adds a checkbox at the start of each row, and one in the header that selects them all:
       * `useDataTableSelection` answers it. Rows are selected by id: `getRowId` says which.
       */
      selection: DataTableSelection<TData>;
      getRowId: (row: TData) => string;
    }
  | {
      selection?: undefined;
      /**
       * Keys the rows: by default a row is its index, the same from one page to the next. Without it, nor
       * `useDataTable`'s `table`, the table cannot tell other rows from the same, and keeps their scroll.
       */
      getRowId?: (row: TData) => string;
    }
) &
  Omit<ComponentProps<"div">, "children">): ReactElement {
  const grid = useGrid({
    columns,
    data,
    empty,
    getRowId,
    headers: headers as DataTableHeaders | undefined,
    onRowClick,
    rowLink,
    selection,
    virtual,
  });

  const { view, rows } = grid;
  const headerRows = <HeaderRows table={grid.table} />;

  function renderRow(row: Row<typeof features, TData>, index: number): ReactElement {
    return <DataTableRow key={row.id} row={row} index={index} opening={{ onRowClick, rowLink }} />;
  }

  function tableScroll(): ReactElement {
    return (
      <TableScroll
        label={label}
        viewport={grid.viewport}
        size={grid.size}
        heldEdges={grid.heldEdges}
      >
        <TableGrid label={label} head={grid.head} busy={busy} headerRows={headerRows}>
          <TableRows
            renderRow={renderRow}
            rows={rows}
            items={grid.items}
            totalSize={grid.totalSize}
            columnCount={grid.columnCount}
            empty={empty}
            keepFocusInTable={grid.keepFocusInTable}
          />
        </TableGrid>
      </TableScroll>
    );
  }

  // As tall as its rows, up to the height its parent gives it (a column of flex with a height, the table not told to
  // grow): past it, the rows scroll in its own viewport. To fill the height whatever the rows, give it `flex-1`. The
  // header stays in the table to keep its columns, its cells sticky (a table does not keep a sticky section above its
  // rows); the footer, one cell wide, sits below the scroll area, so the scrollbar runs along the rows only.
  return (
    <ViewContext value={view}>
      <TableRoot
        // A column held at the end draws its own edge: the shade of the end would darken it.
        data-sticky-end={grid.hasStickyEnd || undefined}
        label={scoped("Selection of", label)}
        className={cn(
          "group/table flex min-h-0 flex-col overflow-hidden rounded-xl border bg-surface",
          className,
        )}
        {...props}
        {...rootSelection(selection, grid.selectionRows, view.virtual)}
      >
        {tableScroll()}
        {view.opens && <RowsHint id={view.hintId} selecting={view.selecting} />}
        <LiveRegions sorting={grid.sortMessage} empty={grid.emptyMessage} />
        <TableFooter>{footer}</TableFooter>
      </TableRoot>
    </ViewContext>
  );
}
