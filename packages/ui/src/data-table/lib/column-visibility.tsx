import { cn } from "cn";
import type { ReactElement } from "react";
import { Fragment, useRef } from "react";
import type { RowData } from "@tanstack/react-table";
import { Columns3Icon, PinIcon } from "lucide-react";

import { Button } from "@quack/ui/components/button";
import type { DataTableColumn } from "#/data-table/lib/columns.tsx";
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
// Named by its whole path, nested groups included: two columns of one name in two groups stay apart.
function pathOf(parent: string | undefined, title: string): string {
  if (parent === undefined) return title;

  return `${parent} · ${title}`;
}

// A URL that hides every column hides none, as the table shows it.
function hiddenOf(toggles: readonly Toggle[], hiddenColumns: readonly string[]): readonly string[] {
  if (toggles.every((toggle) => hiddenColumns.includes(toggle.id))) return [];

  return hiddenColumns;
}

function togglesOf<TData extends RowData>(
  columns: readonly DataTableColumn<TData>[],
  group?: string,
): readonly Toggle[] {
  return columns.flatMap((column): readonly Toggle[] => {
    if (column.columns !== undefined) return togglesOf(column.columns, pathOf(group, column.title));

    if (column.title === undefined) return [];

    return [
      {
        id: column.id,
        pinnable: group === undefined,
        title: pathOf(group, column.title),
      },
    ];
  });
}

function columnsTrigger(): ReactElement {
  return (
    <MenuTrigger
      render={
        <Button data-slot="data-table-column-visibility" variant="secondary" size="default" />
      }
    >
      <Columns3Icon />
      Columns
    </MenuTrigger>
  );
}

function groupLabel(): ReactElement {
  return <MenuGroupLabel>Columns shown</MenuGroupLabel>;
}

/**
 * A menu that shows or hides the columns of a table, each named by its `title` (a group's prefixed to its columns').
 * The last column shown cannot be hidden. With `table.setColumnPinned` (what `useDataTable` answers), a pin beside
 * each column outside a group holds it at the start of the rows while the others scroll.
 */
export function DataTableColumnVisibility<TData extends RowData>({
  table,
  columns,
}: Readonly<{
  table: {
    readonly hiddenColumns: readonly string[];
    readonly setColumnVisible: (id: string, visible: boolean) => void;
    readonly pinnedColumns?: readonly string[];
    readonly setColumnPinned?: (id: string, pinned: boolean) => void;
  };
  columns: readonly DataTableColumn<TData>[];
}>): ReactElement {
  const toggles = togglesOf(columns);

  const hidden = hiddenOf(toggles, table.hiddenColumns);

  const shown = toggles.filter((toggle) => !hidden.includes(toggle.id));
  // The ticks sent and not back yet in `hiddenColumns` (a slow store): a quick tick acts on them, not on this render.
  const sent = useRef({ from: "", visible: new Map<string, boolean>() });

  function pendingVisibility(): Map<string, boolean> {
    const from = table.hiddenColumns.join("\n");

    if (sent.current.from !== from) sent.current = { from, visible: new Map() };

    return sent.current.visible;
  }

  const rows = toggles.map((toggle) => {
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

          function isShown(id: string): boolean {
            return pending.get(id) ?? !hidden.includes(id);
          }

          const next = !isShown(toggle.id);

          // The last column shown stays, even when the hides before it are still on their way.
          if (!next && toggles.filter((candidate) => isShown(candidate.id)).length <= 1) return;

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

    function pinToggle(setPinned: (id: string, pinned: boolean) => void): ReactElement {
      return (
        <MenuCheckboxItem
          indicator="none"
          value={`pin-${toggle.id}`}
          checked={pinned}
          closeOnSelect={false}
          aria-label={`Pin ${toggle.title}`}
          onCheckedChange={(next) => {
            setPinned(toggle.id, next);
          }}
        >
          <PinIcon
            className={cn("text-muted-foreground", pinned && "fill-current text-foreground")}
          />
        </MenuCheckboxItem>
      );
    }

    if (setColumnPinned === undefined) return <Fragment key={toggle.id}>{visibility}</Fragment>;

    // The pin sits beside its column, an item of its own: the arrow keys reach it next.
    return (
      <div key={toggle.id} className="flex items-center gap-1">
        {visibility}
        {toggle.pinnable && pinToggle(setColumnPinned)}
      </div>
    );
  });

  return (
    <Menu>
      {columnsTrigger()}
      <MenuContent align="end" className="min-w-44">
        <MenuGroup>
          {groupLabel()}
          {rows}
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}
