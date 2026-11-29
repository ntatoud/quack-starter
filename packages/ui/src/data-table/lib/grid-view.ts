import { createContext, useContext, useId, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";
import type { ReactTable, RowData } from "@tanstack/react-table";
import type { Virtualizer } from "@tanstack/react-virtual";
import type { usePinLayout } from "#/data-table/lib/use-pin-layout.ts";
import { useRowFocus } from "#/data-table/lib/use-row-focus.ts";
import type {
  features,
  DataTableHeaders,
  RowClickEvent,
  RowLink,
} from "#/data-table/lib/columns.tsx";

type RowClick<TData> = (row: TData, event: RowClickEvent) => void;

/** How a row opens, which the context cannot hold: it is typed by the row's data. */
interface RowOpening<TData> {
  readonly rowLink: RowLink<TData> | undefined;
  readonly onRowClick: RowClick<TData> | undefined;
}

/** What the parts of the table (its headers, rows and cells) read from it, so they need no props to carry it. */
interface View {
  readonly headers: DataTableHeaders | undefined;
  readonly pins: ReturnType<typeof usePinLayout>["pins"];
  readonly focus: ReturnType<typeof useRowFocus>;
  readonly viewport: RefObject<HTMLDivElement | null>;
  readonly headerHeight: number;
  readonly headerRowCount: number;
  readonly rowCount: number;
  readonly virtual: boolean;
  readonly opens: boolean;
  readonly selecting: boolean;
  readonly firstLinkedIndex: number;
  readonly hintId: string;
  readonly tabbableId: string | undefined;
}

const ViewContext = createContext<View | null>(null);

function useView(): View {
  const view = useContext(ViewContext);

  if (view === null) throw new Error("A part of the table renders outside its DataTable");

  return view;
}

// Clickable rows are one stop of the Tab key, at the row last focused (the first at the start). In a virtual table,
// only the rows in view are rendered: the first of them when the last focused is not. Not the first rendered, which
// may be one of the rows kept above the view: the first in view, so Tab does not scroll the table back.
function firstInViewOf(
  items: readonly { index: number; start: number }[],
  scrollOffset: number | null,
): { index: number; start: number } | undefined {
  return items.find((item) => item.start >= (scrollOffset ?? 0)) ?? items[0];
}

function tabbableRowOf(
  rows: readonly { id: string }[],
  {
    items,
    scrollOffset,
    activeRow,
    isVirtual,
  }: {
    items: readonly { index: number; start: number }[];
    scrollOffset: number | null;
    activeRow: string | null;
    isVirtual: boolean;
  },
) {
  const rendered = isVirtual ? items.flatMap((item) => rows[item.index] ?? []) : rows;

  if (activeRow !== null && rendered.some((row) => row.id === activeRow)) return activeRow;

  return rows[isVirtual ? (firstInViewOf(items, scrollOffset)?.index ?? 0) : 0]?.id;
}

// What the parts of the table read from it: the row last focused, the Tab stop, and the way a row opens.
function useRowsView<TData extends RowData>({
  table,
  headers,
  pins,
  viewport,
  headerHeight,
  virtualizer,
  selectable,
  rowLink,
  onRowClick,
}: {
  table: ReactTable<typeof features, TData>;
  headers: DataTableHeaders | undefined;
  pins: View["pins"];
  viewport: RefObject<HTMLDivElement | null>;
  headerHeight: number;
  virtualizer: Virtualizer<HTMLDivElement, Element>;
  selectable: boolean;
  rowLink: RowLink<TData> | undefined;
  onRowClick: RowClick<TData> | undefined;
}): View {
  // The virtualizer changes inside and keeps its identity: memoized by it, its rows would never change. The table is
  // a new object whenever its options or its state change.
  "use no memo";

  const { rows } = table.getRowModel();
  const isVirtual = virtualizer.options.enabled;

  const focus = useRowFocus({
    rowCount: rows.length,
    rowsKey: headers?.rowsKey ?? rows[0]?.id,
    viewport,
    virtualizer,
  });

  return {
    // The checkbox column comes first, and holds no link.
    firstLinkedIndex: selectable ? 1 : 0,
    focus,
    headerHeight,
    headerRowCount: table.getHeaderGroups().length,
    headers,
    hintId: useId(),
    opens: onRowClick !== undefined || rowLink !== undefined,
    pins,
    rowCount: rows.length,
    selecting: selectable,
    tabbableId: tabbableRowOf(rows, {
      activeRow: focus.activeRow,
      isVirtual,
      items: virtualizer.getVirtualItems(),
      scrollOffset: virtualizer.scrollOffset,
    }),
    viewport,
    virtual: isVirtual,
  };
}

/** Watches the width of an element and the height of another, in pixels. */
function useSize(
  width: RefObject<HTMLElement | null>,
  height: RefObject<HTMLElement | null>,
): { height: number; width: number } {
  const [size, setSize] = useState({ height: 0, width: 0 });
  useLayoutEffect(() => {
    function measure() {
      setSize({
        height: height.current?.offsetHeight ?? 0,
        width: width.current?.clientWidth ?? 0,
      });
    }

    measure();
    const observer = new ResizeObserver(measure);

    if (width.current !== null) observer.observe(width.current);

    if (height.current !== null) observer.observe(height.current);

    return () => {
      observer.disconnect();
    };
  }, [width, height]);

  return size;
}

export { ViewContext, useView, useRowsView, useSize };

export type { RowClick, RowOpening, View };
