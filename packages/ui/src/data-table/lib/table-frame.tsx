import type { ComponentProps, RefCallback, ReactElement, ReactNode, RefObject } from "react";
import type { Row, RowData } from "@tanstack/react-table";
import type { VirtualItem } from "@tanstack/react-virtual";
import {
  ScrollArea as ScrollAreaPrimitive,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { RowSelectionRoot } from "#/data-table/lib/row-selection-parts.tsx";
import type { RowSelectionRow as RowOfSelection } from "#/data-table/lib/row-selection.ts";
import { ScrollBar } from "@quack/ui/components/scroll-area";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@quack/ui/components/table";
import type { features } from "#/data-table/lib/columns.tsx";
import { useView } from "#/data-table/lib/grid-view.ts";

// Two empty rows keep the height of the rows out of view, so the scrollbar stays true.
function RowSpacer({ height }: { height: number }): ReactElement {
  return (
    <tr aria-hidden="true" style={{ "--row-height": `${height}px` }} className="h-(--row-height)" />
  );
}

function TableRows<TData extends RowData>({
  rows,
  items,
  totalSize,
  columnCount,
  empty,
  keepFocusInTable,
  renderRow,
}: {
  renderRow: (row: Row<typeof features, TData>, index: number) => ReactElement;
  rows: readonly Row<typeof features, TData>[];
  items: readonly VirtualItem[];
  totalSize: number;
  columnCount: number;
  empty: ReactNode;
  keepFocusInTable: RefCallback<HTMLDivElement>;
}): ReactNode {
  const { virtual } = useView();

  if (rows.length === 0)
    return (
      <TableRow hoverable={false}>
        <TableCell colSpan={columnCount}>
          {/* As wide as the viewport and held at its start: a table wider than the screen keeps it in view. */}
          <div
            ref={keepFocusInTable}
            className="sticky start-3 w-(--empty-width) max-w-full wrap-anywhere whitespace-normal"
          >
            {empty}
          </div>
        </TableCell>
      </TableRow>
    );

  if (!virtual) return rows.map((row, index) => renderRow(row, index));

  return (
    <>
      <RowSpacer height={items[0]?.start ?? 0} />
      {items.map((item) => {
        const row = rows[item.index];

        return row && renderRow(row, item.index);
      })}
      <RowSpacer height={totalSize - (items.at(-1)?.end ?? 0)} />
    </>
  );
}

/** The root of the table: with a selection, the root of its primitive (the table is named for an agent by it). */
function TableRoot({
  selection,
  label,
  style,
  ...props
}: {
  selection?: {
    selected: ReadonlySet<string>;
    onSelectedChange: (selected: ReadonlySet<string>) => void;
    rows: readonly RowOfSelection[];
    allRows: boolean;
  };
  label?: string | undefined;
} & Omit<ComponentProps<"div">, "className"> & { className: string }): ReactElement {
  // A part's `style` is never an explicit `undefined`, as a div's may be.
  const styled = { ...(style && { style }) };

  if (selection === undefined) return <div data-slot="data-table" {...styled} {...props} />;

  return (
    <RowSelectionRoot
      {...selection}
      {...(label !== undefined && { "aria-label": label })}
      {...styled}
      {...props}
    />
  );
}

/** The scroll area of the table: its scrollbars, and the shades that say there are columns past an edge. */
function TableScroll({
  label,
  viewport,
  size,
  heldEdges,
  children,
}: {
  label: string | undefined;
  viewport: RefObject<HTMLDivElement | null>;
  size: { width: number; height: number };
  heldEdges: { start: number; end: number };
  children: ReactNode;
}): ReactElement {
  return (
    // The table's own variables sit here, not on its root, whose `style` is the app's (a height).
    <ScrollAreaPrimitive
      style={{
        // The viewport less the padding of a cell; `auto` until measured (the server knows no width), so the
        // empty slot spans its cell meanwhile.
        "--empty-width": size.width > 0 ? `calc(${size.width}px - var(--spacing) * 6)` : "auto",
        "--header-height": `${size.height}px`,
        "--held-end": `${heldEdges.end}px`,
        "--held-start": `${heldEdges.start}px`,
      }}
      className="group/scroll relative flex min-h-0 flex-1 flex-col"
      // Named for an agent, which lists the scroll area among the components of the page.
      {...(label !== undefined && { "aria-label": `Scrolling of ${label}` })}
    >
      <ScrollAreaViewport
        ref={viewport}
        // Focusable by code whatever it holds: the focus of a row or an empty slot that goes lands here.
        tabIndex={-1}
        // The horizontal scrollbar overlays the rows: its height (h-2.5) is kept free below the last one. No
        // rubber band at the edges: it would drag the sticky header off the rows, and a horizontal one would swipe
        // back in history. A table with nothing to scroll still lets the page scroll under the wheel.
        className="size-full scroll-pt-(--header-height) overscroll-x-none outline-none focus-visible:ring-3 focus-visible:ring-ring/50 group-data-overflow-x/scroll:pb-2.5 data-overflow-y:overscroll-y-none"
      >
        {/* Watched for its size: rows that come or go (a search, a page) update the scrollbars and the shades. */}
        <ScrollAreaContent>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      {/* The track starts below the header, a padding the thumb is sized without. */}
      <ScrollBar autoHide className="z-20 pt-(--header-height)" />
      {/* A scrollbar that shows on hover only says nothing of the columns past the edge: a shade does. */}
      <div
        aria-hidden="true"
        data-slot="data-table-overflow-start"
        className="pointer-events-none absolute inset-y-0 start-(--held-start) z-20 w-6 from-shade to-transparent opacity-0 transition-opacity group-[[data-overflow-x]:not([data-at-x-start])]/scroll:opacity-100 motion-reduce:transition-none ltr:bg-linear-to-r rtl:bg-linear-to-l"
      />
      <div
        aria-hidden="true"
        data-slot="data-table-overflow-end"
        className="pointer-events-none absolute inset-y-0 end-(--held-end) z-20 w-6 from-shade to-transparent opacity-0 transition-opacity group-[[data-overflow-x]:not([data-at-x-end])]/scroll:opacity-100 motion-reduce:transition-none ltr:bg-linear-to-l rtl:bg-linear-to-r"
      />
      {/* The track runs along the columns that scroll only, between those held at each end: a padding the scroll area
            counts when it sizes the thumb. */}
      <ScrollBar orientation="horizontal" className="z-20 ps-(--held-start) pe-(--held-end)" />
      <ScrollAreaCorner />
    </ScrollAreaPrimitive>
  );
}

/** One region per message: a region is read whole when it changes, so a sorting would be read again with every empty result after it. */
function LiveRegions({ sorting, empty }: { sorting: string; empty: string }): ReactElement {
  return (
    <>
      <output className="sr-only">{sorting}</output>
      <output className="sr-only">{empty}</output>
    </>
  );
}

function TableFooter({ children }: { children: ReactNode }): ReactElement | null {
  if (children === undefined) return null;

  return (
    <div
      data-slot="data-table-footer"
      className="@container border-t bg-muted/50 px-3 py-2 text-sm"
    >
      {children}
    </div>
  );
}

function TableGrid({
  label,
  head,
  busy,
  headerRows,
  children,
}: {
  headerRows: ReactNode;
  label: string | undefined;
  head: RefObject<HTMLTableSectionElement | null>;
  busy: boolean;
  children: ReactNode;
}): ReactElement {
  const { headerRowCount, rowCount, virtual } = useView();

  return (
    <Table
      aria-label={label}
      // Assistive tech counts the rows in the DOM: with only those in view there, it is told how many there are.
      // With no row, the empty slot is a row of its own: the count is left to the DOM.
      {...(virtual && rowCount > 0 && { "aria-rowcount": headerRowCount + rowCount })}
    >
      {/* Sticky as a whole: its rows, as many as the groups of columns are deep, stay stacked. */}
      <TableHeader ref={head} sticky>
        {headerRows}
      </TableHeader>
      <TableBody aria-busy={busy || undefined}>{children}</TableBody>
    </Table>
  );
}

function RowsHint({ id, selecting }: Readonly<{ id: string; selecting: boolean }>): ReactElement {
  return (
    <span id={id} hidden>
      {selecting
        ? "Enter opens a row, Space selects it; the arrow keys move between rows."
        : "Enter opens a row; the arrow keys move between rows."}
    </span>
  );
}

export { TableRows, TableRoot, TableScroll, LiveRegions, TableFooter, TableGrid, RowsHint };
