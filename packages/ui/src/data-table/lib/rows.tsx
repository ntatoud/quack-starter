import type { FocusEvent, KeyboardEvent, MouseEvent, ReactElement } from "react";
import { FlexRender } from "@tanstack/react-table";
import type { Cell, Row, RowData } from "@tanstack/react-table";
import { cn } from "cn";
import { onRowKeyDown } from "#/data-table/lib/row-keyboard.ts";
import { selectColumnId } from "#/data-table/lib/use-pin-layout.ts";
import type { RowLinkProps } from "#/data-table/lib/row-link.ts";
import { SelectableRow } from "#/data-table/lib/selection.tsx";
import { TableCell } from "@quack/ui/components/table";
import { layoutOf, heldProps } from "#/data-table/lib/columns.tsx";
import type { features, RowLink } from "#/data-table/lib/columns.tsx";
import { useView } from "#/data-table/lib/grid-view.ts";
import type { RowClick, RowOpening, View } from "#/data-table/lib/grid-view.ts";

// What a click on a row leaves alone: its own controls, and what renders outside it (a menu, a dialog opened from it,
// whose React events still bubble through the row).
const interactive =
  "a, button, input, select, textarea, label, summary, [role=button], [role=link], [role=menuitem], [role=checkbox], [role=switch], [data-row-click-ignore]";

const rowLinkSlot = "data-table-row-link";

// The controls of a cell stay above the link that covers it, and keep their own action.
const controlsAboveRowLink =
  "[&_:is(button,input,select,textarea,label,summary,[role=button],[role=checkbox],[role=switch],[role=menuitem],a:not([data-slot=data-table-row-link]))]:relative [&_:is(button,input,select,textarea,label,summary,[role=button],[role=checkbox],[role=switch],[role=menuitem],a:not([data-slot=data-table-row-link]))]:z-2";

function isOwnClick(event: MouseEvent<HTMLElement>) {
  const { target } = event;

  if (!(target instanceof Element) || !event.currentTarget.contains(target)) return false;
  const control = target.closest(interactive);

  if (control !== null && event.currentTarget.contains(control)) return false;

  // A drag that selected text is not a click.
  return (globalThis.getSelection()?.toString() ?? "") === "";
}

function rowLinkProps(hidden: boolean): RowLinkProps {
  return {
    className: "absolute inset-0 z-1",
    "data-slot": rowLinkSlot,
    tabIndex: -1,
    // Read once per row, in its first cell: the same link in every cell would be heard in every cell.
    ...(hidden && { "aria-hidden": true }),
  };
}

function DataTableCell<TData extends RowData>({
  cell,
  row,
  cellIndex,
  rowLink,
}: {
  cell: Cell<typeof features, TData>;
  row: Row<typeof features, TData>;
  cellIndex: number;
  rowLink: RowLink<TData> | undefined;
}) {
  const { pins, firstLinkedIndex } = useView();
  const layout = layoutOf(cell.column.columnDef, cell.column.id);
  const pin = pins.of(cell.column.id);
  const held = heldProps(pin, layout.sticky);
  const linked = rowLink !== undefined && cell.column.id !== selectColumnId;

  return (
    <TableCell
      {...held}
      // The link covers the cell: a sticky cell already holds it, any other one is made to. `isolate` keeps the
      // link of a cell scrolling under the pinned ones below them, and their checkboxes.
      {...(linked && {
        className: cn(held.sticky === false && "relative isolate", controlsAboveRowLink),
      })}
      {...(pin !== undefined && {
        style: { "--pin-start": `${pin.start}px` },
      })}
      shrink={layout.shrink}
      align={layout.align}
      // The cell of the checkbox selects, it does not open the row.
      {...(cell.column.id === selectColumnId && { "data-row-click-ignore": true })}
    >
      <FlexRender cell={cell} />
      {linked && rowLink(row.original, rowLinkProps(cellIndex !== firstLinkedIndex))}
    </TableCell>
  );
}

// Enter follows the link of a row that is one, and opens any other.
function openRowWith<TData extends RowData>(
  { rowLink, onRowClick }: RowOpening<TData>,
  row: Row<typeof features, TData>,
) {
  return (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (rowLink === undefined) onRowClick?.(row.original, event);
    else
      event.currentTarget.querySelector<HTMLAnchorElement>(`a[data-slot=${rowLinkSlot}]`)?.click();
  };
}

function clickProps<TData extends RowData>(onRowClick: RowClick<TData>, row: TData) {
  return {
    // The middle button clicks through `auxclick`: it opens the row too, the event telling where (a new tab).
    onAuxClick: (event: MouseEvent<HTMLTableRowElement>) => {
      if (event.button === 1 && isOwnClick(event)) onRowClick(row, event);
    },
    onClick: (event: MouseEvent<HTMLTableRowElement>) => {
      if (isOwnClick(event)) onRowClick(row, event);
    },
  };
}

function openRowProps<TData extends RowData>(
  view: View & RowOpening<TData>,
  row: Row<typeof features, TData>,
  index: number,
) {
  const { focus, hintId, onRowClick, rowLink, tabbableId } = view;
  const tabbable = row.id === tabbableId;

  return {
    // Said when the focus enters the rows, not again on every row it moves to.
    ...(tabbable && { "aria-describedby": hintId }),
    onFocus: (event: FocusEvent<HTMLTableRowElement>) => {
      if (event.target === event.currentTarget) focus.setActiveRow(row.id);
    },
    tabIndex: tabbable ? 0 : -1,
    ...(onRowClick !== undefined && rowLink === undefined && clickProps(onRowClick, row.original)),
    onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
      onRowKeyDown(event, {
        focusRow: focus.focusRow,
        headerHeight: view.headerHeight,
        index,
        open: openRowWith(view, row),
        rowCount: view.rowCount,
        selecting: view.selecting,
        viewport: view.viewport,
      });
    },
  };
}

function DataTableRow<TData extends RowData>({
  row,
  index,
  opening,
}: {
  row: Row<typeof features, TData>;
  index: number;
  opening: RowOpening<TData>;
}): ReactElement {
  // The row keeps its identity when the columns change (one pinned, hidden, or moved): memoized by it, its cells would
  // stay in their old order under the new headers.
  "use no memo";

  const view = useView();
  const { focus, headerRowCount, opens, selecting, virtual } = view;

  return (
    <SelectableRow
      {...(selecting && { rowId: row.id })}
      data-row-index={index}
      interactive={opens}
      {...(!virtual && { ref: focus.keepRowFocus })}
      {...(opens && openRowProps({ ...view, ...opening }, row, index))}
      {...(virtual && {
        // The header rows come first, and `aria-rowindex` starts at 1.
        "aria-rowindex": headerRowCount + index + 1,
        "data-index": index,
        ref: focus.measureRow,
      })}
    >
      {row.getAllCells().map((cell, cellIndex) => (
        <DataTableCell
          key={cell.id}
          cell={cell}
          row={row}
          cellIndex={cellIndex}
          rowLink={opening.rowLink}
        />
      ))}
    </SelectableRow>
  );
}

export { DataTableRow };
