import { useState } from "react";
import type { ReactElement } from "react";
import { DataTable, DataTableSelectionBar, useDataTableSelection } from "@quack/ui/data-table";
import { columns, people } from "#/data-table/selection-data.ts";
import type { Person } from "#/data-table/selection-data.ts";

interface HarnessProps {
  rows?: readonly Person[];
  initial?: readonly string[];
  onRowClick?: (id: string) => void;
  onAction?: (ids: readonly string[]) => void;
}

function Harness({ rows = people, initial, onRowClick, onAction }: HarnessProps): ReactElement {
  const selection = useDataTableSelection<Person>({
    canSelect: (person) => person.locked !== true,
    rowLabel: (person) => `Select ${person.name}`,
    ...(initial !== undefined && { initial }),
  });

  const [shown, setShown] = useState(rows);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setShown(rows.slice(3));
        }}
      >
        Next page
      </button>
      <DataTableSelectionBar
        count={selection.count}
        onClear={() => {
          selection.clear();
        }}
      >
        <button type="button" onClick={() => onAction?.(selection.ids)}>
          Archive
        </button>
      </DataTableSelectionBar>
      <DataTable
        columns={columns}
        data={shown}
        label="People"
        getRowId={(person) => person.id}
        selection={selection}
        {...(onRowClick && {
          onRowClick: (person: Person) => {
            onRowClick(person.id);
          },
        })}
      />
    </>
  );
}

export { Harness };

export type { HarnessProps };
