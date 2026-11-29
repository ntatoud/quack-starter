import { useMemo, useState } from "react";
import type { RowData, Row } from "@tanstack/react-table";
import { isText } from "#/lib/guards.ts";
import type { RowSelectionRow as RowOfSelection } from "#/data-table/lib/row-selection.ts";
import type { DataTableSelection } from "#/data-table/lib/selection.tsx";
import type { DataTableSorting } from "#/data-table/lib/state.ts";
import {
  ariaSort,
  isTitled,
  isGroup,
  visibleColumns,
  hasTitledLeaf,
  selectColumn,
  definitionOf,
  titleOf,
  idsOf,
} from "#/data-table/lib/columns.tsx";
import type {
  features,
  ColumnDefOf,
  DataTableHeaders,
  DataTableColumn,
} from "#/data-table/lib/columns.tsx";

/** The columns the table is built from, and the ids of those pinned. */
interface ColumnDefinitions<TData extends RowData> {
  readonly definitions: readonly ColumnDefOf<TData>[];
  readonly pinned: readonly string[];
}

// Columns declared once keep their identity, so the table does not rebuild them on every render. The checkboxes read
// the selection from a context, so a new selection does not rebuild them either.
function useColumnDefinitions<TData extends RowData>(
  columns: readonly DataTableColumn<TData>[],
  headers: DataTableHeaders | undefined,
  selectable: boolean,
): ColumnDefinitions<TData> {
  const hiddenKey = (headers?.hiddenColumns ?? []).join("\n");
  const pinnedKey = (headers?.pinnedColumns ?? []).join("\n");

  return useMemo(() => {
    const all = columns;
    const visible = visibleColumns(all, new Set(idsOf(hiddenKey)));
    // A URL that hides every column with a title hides none, as the menu of columns reads it: a table of its untitled
    // columns only (the actions of a row) is no table.
    const kept = hasTitledLeaf(visible) ? visible : all;

    // Pinned columns come first, in the order they were pinned: only a column with a title, outside any group (a
    // group's header spans its columns, which must stay together).
    const pins = idsOf(pinnedKey).flatMap((id) =>
      kept.filter((column) => !isGroup(column) && isTitled(column) && column.id === id),
    );

    const ordered = [...pins, ...kept.filter((column) => !pins.includes(column))].map((column) =>
      definitionOf(column),
    );

    return {
      definitions: selectable ? [selectColumn<TData>(), ...ordered] : ordered,
      pinned: pins.map((column) => column.id ?? ""),
    };
  }, [columns, hiddenKey, pinnedKey, selectable]);
}

// Computed when the rows or the callbacks change, not on every render (a virtual table renders on every frame of a
// scroll); kept by what they answer, so `canSelect` and `rowLabel` written inline do not make every checkbox render
// again.
function useSelectionRows<TData extends RowData>(
  rows: readonly Row<typeof features, TData>[],
  selection: DataTableSelection<TData> | undefined,
): readonly RowOfSelection[] | null {
  const selecting = selection !== undefined;
  const canSelect = selection?.canSelect;
  const rowLabel = selection?.rowLabel;

  const { selectableKey, labelsKey } = useMemo(
    () => ({
      labelsKey:
        selecting && rowLabel !== undefined
          ? JSON.stringify(rows.map((row) => rowLabel(row.original)))
          : "[]",
      selectableKey: selecting
        ? rows.flatMap((row) => ((canSelect?.(row.original) ?? true) ? [row.id] : [])).join("\n")
        : "",
    }),
    [rows, selecting, canSelect, rowLabel],
  );

  return useMemo<readonly RowOfSelection[] | null>(() => {
    if (!selecting) return null;
    const selectableIds = new Set(idsOf(selectableKey));
    const names = [JSON.parse(labelsKey)].flat().filter((name) => isText(name));

    return rows.map((row, index) => ({
      label: names[index] === "" ? undefined : names[index],
      selectable: selectableIds.has(row.id),
      value: row.id,
    }));
  }, [rows, selecting, selectableKey, labelsKey]);
}

function sortMessageOf<TData extends RowData>(
  columns: readonly DataTableColumn<TData>[],
  sorting: DataTableSorting | undefined,
) {
  const title = sorting === undefined ? undefined : titleOf(columns, sorting.column);

  if (sorting === undefined || title === undefined) return "";

  return `Sorted by ${title}, ${ariaSort[sorting.direction]}`;
}

// Most screen readers say nothing when `aria-sort` changes: the table says the new sorting itself.
function useSortAnnouncement<TData extends RowData>(
  columns: readonly DataTableColumn<TData>[],
  sorting: DataTableSorting | undefined,
): string {
  const sortingKey = sorting === undefined ? "" : `${sorting.column}:${sorting.direction}`;
  const [lastSortingKey, setLastSortingKey] = useState(sortingKey);
  const [message, setMessage] = useState("");

  if (lastSortingKey !== sortingKey) {
    setLastSortingKey(sortingKey);
    setMessage(sortMessageOf(columns, sorting));
  }

  return message;
}

export { useColumnDefinitions, useSelectionRows, useSortAnnouncement };

export type { ColumnDefinitions };
