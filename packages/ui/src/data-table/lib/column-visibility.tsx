import type { ReactElement } from "react";
import { Fragment, useRef } from "react";
import type { RowData } from "@tanstack/react-table";
import { Columns3Icon, PinIcon } from "lucide-react";

import { Button } from "@quack/ui/components/button";
import type { DataTableColumn } from "#/data-table/lib/data-table.tsx";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuTrigger,
} from "@quack/ui/components/menu";

interface Toggle {
  readonly id: string;
  readonly title: string;
  /** Outside any group: a group's columns stay together, so none of them can be pinned. */
  readonly pinnable: boolean;
}

// A column with no `title` has no name to list it by: it always shows.
const togglesOf = (
  columns: readonly DataTableColumn<RowData>[],
  group?: string,
): readonly Toggle[] =>
  columns.flatMap((column): readonly Toggle[] => {
    if (column.columns !== undefined)
      // Named by its whole path, nested groups included: two columns of one name in two groups stay apart.
      return togglesOf(
        column.columns,
        group === undefined ? column.title : `${group} · ${column.title}`,
      );

    if (column.title === undefined) return [];

    return [
      {
        id: column.id,
        pinnable: group === undefined,
        title: group === undefined ? column.title : `${group} · ${column.title}`,
      },
    ];
  });

/**
 * A menu that shows or hides the columns of a table, each named by its `title` (a group's prefixed to its columns').
 * The last column shown cannot be hidden. With `table.setColumnPinned` (what `useDataTable` answers), a pin beside
 * each column outside a group holds it at the start of the rows while the others scroll.
 */
export function DataTableColumnVisibility<TData extends RowData>({
  table,
  columns,
}: {
  table: {
    readonly hiddenColumns: readonly string[];
    readonly setColumnVisible: (id: string, visible: boolean) => void;
    readonly pinnedColumns?: readonly string[];
    readonly setColumnPinned?: (id: string, pinned: boolean) => void;
  };
  columns: readonly DataTableColumn<TData>[];
}): ReactElement {
  const toggles = togglesOf(columns as readonly DataTableColumn<RowData>[]);

  // A URL that hides every column hides none, as the table shows it.
  const hidden = toggles.every((toggle) => table.hiddenColumns.includes(toggle.id))
    ? []
    : table.hiddenColumns;

  const shown = toggles.filter((toggle) => !hidden.includes(toggle.id));
  // The ticks sent and not back yet in `hiddenColumns` (a slow store): a quick tick acts on them, not on this render.
  const sent = useRef({ from: "", visible: new Map<string, boolean>() });

  const pendingVisibility = () => {
    const from = table.hiddenColumns.join("\n");

    if (sent.current.from !== from) sent.current = { from, visible: new Map() };

    return sent.current.visible;
  };

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button data-slot="data-table-column-visibility" variant="secondary" size="default" />
        }
      >
        <Columns3Icon />
        Columns
      </MenuTrigger>
      <MenuContent align="end" className="min-w-44">
        <MenuGroup>
          <MenuGroupLabel>Columns shown</MenuGroupLabel>
          {toggles.map((toggle) => {
            const checked = !hidden.includes(toggle.id);
            const pinned = table.pinnedColumns?.includes(toggle.id) ?? false;
            const { setColumnPinned } = table;

            const visibility = (
              <MenuCheckboxItem
                indicator="checkbox"
                value={toggle.id}
                className="flex-1"
                checked={checked}
                disabled={checked && shown.length === 1}
                onCheckedChange={() => {
                  const pending = pendingVisibility();
                  const isShown = (id: string) => pending.get(id) ?? !hidden.includes(id);
                  const next = !isShown(toggle.id);

                  // The last column shown stays, even when the hides before it are still on their way.
                  if (!next && toggles.filter((t) => isShown(t.id)).length <= 1) return;

                  // From every column hidden in the URL, hiding one shows the others.
                  if (hidden !== table.hiddenColumns)
                    for (const other of toggles)
                      if (other.id !== toggle.id && !pending.has(other.id)) {
                        table.setColumnVisible(other.id, true);
                        pending.set(other.id, true);
                      }

                  table.setColumnVisible(toggle.id, next);
                  pending.set(toggle.id, next);
                }}
              >
                {toggle.title}
              </MenuCheckboxItem>
            );

            if (setColumnPinned === undefined)
              return <Fragment key={toggle.id}>{visibility}</Fragment>;

            // The pin sits beside its column, an item of its own: the arrow keys reach it next.
            return (
              <div key={toggle.id} className="flex items-center gap-1">
                {visibility}
                {toggle.pinnable && (
                  <MenuCheckboxItem
                    indicator="none"
                    value={`pin-${toggle.id}`}
                    checked={pinned}
                    closeOnSelect={false}
                    aria-label={`Pin ${toggle.title}`}
                    onCheckedChange={(next) => {
                      setColumnPinned(toggle.id, next);
                    }}
                  >
                    <PinIcon
                      className={pinned ? "fill-current text-foreground" : "text-muted-foreground"}
                    />
                  </MenuCheckboxItem>
                )}
              </div>
            );
          })}
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}
