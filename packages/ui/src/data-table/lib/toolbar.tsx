import { useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { XIcon } from "lucide-react";

import { cn } from "cn";

import { Button } from "@quack/ui/components/button";
import { DataTableAddFilter } from "#/data-table/lib/filters/add-filter.tsx";
import { DataTableFilterChip } from "#/data-table/lib/filters/filter.tsx";
import { DataTableSelectionBar } from "#/data-table/lib/selection.tsx";
import type { DataTableToolbarModel } from "#/data-table/lib/use-data-table.ts";
import { SearchInput } from "@quack/ui/components/search-input";

// A filter asked for from a column header shows the toolbar again, until the selection changes.
function useSelecting(count: number, revealRequests: number): boolean {
  const [reveal, setReveal] = useState({
    active: false,
    count,
    request: revealRequests,
  });

  if (revealRequests !== reveal.request)
    setReveal({ active: true, count, request: revealRequests });
  else if (reveal.active && count !== reveal.count) setReveal({ ...reveal, active: false, count });

  return count > 0 && !(reveal.active && reveal.count === count);
}

// A bar that counts no row hides: it gives way to the toolbar.
function barCount(selecting: boolean, count: number): number {
  if (selecting) return count;

  return 0;
}

/**
 * Above a table: its search (when `search` is given), its filters, a reset once anything narrows the rows, and
 * `children`, the app's own actions, at the end of the row. While rows are selected, `selection` takes its place: how
 * many, the actions on them, and a way to clear them.
 */
export function DataTableToolbar({
  table,
  search,
  selection,
  selectionActions,
  children,
}: {
  table: {
    readonly toolbar: DataTableToolbarModel;
    readonly isFiltered: boolean;
    readonly reset: () => void;
  };
  search?: Omit<ComponentProps<typeof SearchInput>, "ref" | "defaultValue" | "onSearch">;
  /** What `useDataTableSelection` answers: while it holds rows, the bar of `selectionActions` replaces the toolbar. */
  selection?: { readonly count: number; readonly clear: () => void };
  /** The actions on the rows selected. */
  selectionActions?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  const {
    searchRef,
    attachAddFilter,
    search: text,
    onSearch,
    addable,
    onAdd,
    chips,
    onSearchShown,
    revealRequests,
  } = table.toolbar;

  const searchShown = search !== undefined;
  // Before paint: a column header that filters by the search shows its button from the first frame.
  useLayoutEffect(() => {
    onSearchShown(searchShown);

    return (): void => {
      onSearchShown(false);
    };
  }, [onSearchShown, searchShown]);
  const selecting = useSelecting(selection?.count ?? 0, revealRequests);
  const root = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);

  function focusOnEmpty(): HTMLElement | null | undefined {
    return controls.current?.querySelector<HTMLElement>(
      "input:not(:disabled), button:not(:disabled)",
    );
  }

  // Rows selected from a control of the toolbar (an action, a shortcut) hide it: its focus goes to the bar.
  useLayoutEffect(() => {
    if (!selecting || controls.current?.contains(document.activeElement) !== true) return;
    root.current
      ?.querySelector<HTMLElement>("[data-slot=data-table-selection-bar] button:not(:disabled)")
      ?.focus();
  }, [selecting]);

  function filterControls(): ReactElement {
    return (
      <div className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-2">
        {search !== undefined && (
          <SearchInput
            size="md"
            className="w-64 max-w-full"
            delay={300}
            {...search}
            ref={searchRef}
            defaultValue={text}
            onSearch={onSearch}
          />
        )}
        {chips.map(({ key, ...chip }) => (
          <DataTableFilterChip key={key} {...chip} />
        ))}
        <DataTableAddFilter ref={attachAddFilter} filters={addable} onAdd={onAdd} />
        {table.isFiltered && (
          <Button
            variant="ghost"
            size="default"
            onClick={() => {
              table.reset();
            }}
          >
            <XIcon />
            Clear filters
          </Button>
        )}
      </div>
    );
  }

  // The bar and the controls share one cell: the taller sets its height, so the table does not move when they swap.
  return (
    <div
      ref={root}
      data-slot="data-table-toolbar"
      className="grid grid-cols-1 *:col-start-1 *:row-start-1"
    >
      {selection !== undefined && (
        <DataTableSelectionBar
          count={barCount(selecting, selection.count)}
          onClear={() => {
            selection.clear();
          }}
          focusOnEmpty={focusOnEmpty}
        >
          {selectionActions}
        </DataTableSelectionBar>
      )}
      <div
        ref={controls}
        inert={selecting}
        className={cn("flex flex-wrap items-start gap-2", selecting && "invisible")}
      >
        {/* The filters wrap in their own box: the app's actions keep their place at the end of the first line. */}
        {filterControls()}
        {children !== undefined && (
          <div className="ms-auto flex flex-wrap items-center justify-end gap-2">{children}</div>
        )}
      </div>
    </div>
  );
}
