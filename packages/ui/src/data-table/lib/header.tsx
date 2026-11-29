import type { ReactElement } from "react";
import { FlexRender } from "@tanstack/react-table";
import type { Header, ReactTable, RowData } from "@tanstack/react-table";
import { DataTableColumnHeader } from "#/data-table/lib/column-header.tsx";
import type { DataTableSorting } from "#/data-table/lib/state.ts";
import { TableHead, TableRow } from "@quack/ui/components/table";
import { ariaSort, isTitled, layoutOf, heldProps } from "#/data-table/lib/columns.tsx";
import type {
  features,
  DataTableHeaders,
  DataTableTitledColumn,
} from "#/data-table/lib/columns.tsx";
import { useView } from "#/data-table/lib/grid-view.ts";

function filterOpener<TData extends RowData>(
  column: DataTableTitledColumn<TData>,
  table: DataTableHeaders | undefined,
): (() => void) | null {
  const { filter } = column;

  if (filter === undefined || table === undefined || !(table.canFilter?.(filter) ?? true)) {
    return null;
  }

  return () => {
    table.openFilter(filter);
  };
}

function TitledHeader<TData extends RowData>({
  column,
  table,
}: {
  column: DataTableTitledColumn<TData>;
  table: DataTableHeaders | undefined;
}) {
  const onFilter = filterOpener(column, table);
  const align = column.align ?? "start";

  if (column.sortable === true && table !== undefined)
    return (
      <DataTableColumnHeader
        title={column.title}
        align={align}
        {...table.sortHeader(column.id)}
        {...(onFilter !== null && { onFilter })}
      />
    );

  if (onFilter !== null)
    return <DataTableColumnHeader title={column.title} align={align} onFilter={onFilter} />;

  return column.title;
}

function ariaSortOf(sorting: DataTableSorting | undefined, id: string) {
  return sorting?.column === id ? ariaSort[sorting.direction] : undefined;
}

function widthProps(size: number | undefined, spansColumns: boolean) {
  return size !== undefined && !spansColumns
    ? { className: "w-(--column-size) min-w-(--column-size)" }
    : {};
}

function HeaderContent<TData extends RowData>({
  header,
}: {
  header: Header<typeof features, TData>;
}) {
  const { headers } = useView();

  return isTitled(header.column.columnDef) ? (
    <TitledHeader column={header.column.columnDef} table={headers} />
  ) : (
    <FlexRender header={header} />
  );
}

function HeaderCell<TData extends RowData>({ header }: { header: Header<typeof features, TData> }) {
  const { headers, pins } = useView();
  const spansColumns = header.column.columns.length > 0;
  const layout = layoutOf(header.column.columnDef, header.column.id);
  const pin = spansColumns ? undefined : pins.of(header.column.id);
  const sorting = headers?.sorting;

  return (
    <TableHead
      {...(pin !== undefined && { ref: pins.head(header.column.id) })}
      {...heldProps(pin, layout.sticky)}
      colSpan={header.colSpan}
      {...(header.rowSpan > 1 && { rowSpan: header.rowSpan })}
      scope={spansColumns ? "colgroup" : "col"}
      // Chromium exposes a header of scope `colgroup` as a cell.
      role="columnheader"
      aria-sort={ariaSortOf(sorting, header.column.id)}
      shrink={layout.shrink}
      align={layout.align}
      spans={spansColumns}
      style={{
        "--column-size": layout.size === undefined ? "auto" : `${layout.size}px`,
        "--pin-start": `${pin?.start ?? 0}px`,
      }}
      // A width given to a column holds from one page to the next, at least.
      {...widthProps(layout.size, spansColumns)}
    >
      <HeaderContent header={header} />
    </TableHead>
  );
}

function HeaderRows<TData extends RowData>({
  table,
}: {
  table: ReactTable<typeof features, TData>;
}): ReactElement {
  const { virtual } = useView();

  return (
    <>
      {table.getHeaderGroups().map((group, depth) => (
        <TableRow key={group.id} {...(virtual && { "aria-rowindex": depth + 1 })}>
          {/* A column shallower than the others spans the rows above it, from its topmost header down. */}
          {group.headers
            .filter((header) => header.rowSpan > 0)
            .map((header) => (
              <HeaderCell key={header.id} header={header} />
            ))}
        </TableRow>
      ))}
    </>
  );
}

export { HeaderRows };
