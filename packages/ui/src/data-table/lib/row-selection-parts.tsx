"use client";

import { createContext } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";

import { createParts, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import type { PartProps } from "@ui-sdk/react/primitive";

import { rowSelection } from "#/data-table/lib/row-selection.ts";
import type {
  RowSelectionOptions,
  RowSelectionRow as RowOfTable,
} from "#/data-table/lib/row-selection.ts";

const parts = createParts(rowSelection, { box: "span", root: "div", row: "tr" });

export const RowSelectionRow = parts.Row;
export const RowSelectionBox = parts.Box;

export type Api = ReturnType<typeof rowSelection>["api"];

/** What the checkboxes of a table read: the rows, the selection, and the api that changes it. */
export interface SelectionModel {
  readonly api: Api;
  readonly selected: ReadonlySet<string>;
  /** The rows of the table that can be selected. */
  readonly selectable: ReadonlySet<string>;
  readonly rows: readonly RowOfTable[];
  readonly label: (rowId: string) => string | undefined;
  /** Whether the rows selectable are all the rows, though only some show (a virtual table). */
  readonly allRows: boolean;
}

export const SelectionContext = createContext<SelectionModel | null>(null);

/**
 * The root of a table whose rows are selected: it holds the primitive, and shares what its checkboxes read. The
 * selection itself stays the app's (`selected`, `onSelectedChange`): the primitive reports each change and takes the
 * new set back.
 */
export function RowSelectionRoot({
  selected,
  onSelectedChange,
  rows,
  allRows,
  ...props
}: {
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
  rows: readonly RowOfTable[];
  allRows: boolean;
} & Omit<ComponentProps<"div">, "defaultValue" | "children"> & {
    children?: ReactNode;
  }): ReactElement {
  const ids = [...selected];

  const options: RowSelectionOptions = {
    onSelectedChange: (next) => {
      onSelectedChange(new Set(next));
    },
    rows,
    selected: ids,
  };

  const handle = usePrimitive(rowSelection, options);
  const { api } = handle;

  const labelOf = new Map(
    rows.flatMap(({ value, label = "" }) => (label === "" ? [] : [[value, label]])),
  );

  const model: SelectionModel = {
    allRows,
    api,
    label: (rowId) => labelOf.get(rowId),
    rows,
    selectable: new Set(rows.flatMap((row) => (row.selectable ? [row.value] : []))),
    selected,
  };

  // `ComponentProps` allows an explicit `undefined` where `PartProps` does not: the props are the table's, a div's.
  const root = usePart(handle, "root", {}, props as PartProps<"div">, "div");

  return <SelectionContext value={model}>{root}</SelectionContext>;
}
