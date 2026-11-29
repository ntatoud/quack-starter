import { useRef } from "react";
import type { Key, ReactElement, ReactNode } from "react";
import { cn } from "cn";
import { CircleAlertIcon, Loader2Icon, RefreshCwIcon, XIcon } from "lucide-react";

import { Button } from "@quack/ui/components/button";
import { Skeleton } from "@quack/ui/components/skeleton";

function noResultsMessage(searchTerm: string | undefined): string {
  if ((searchTerm ?? "") === "") {
    return "No results";
  }

  return `No results for “${searchTerm}”`;
}

function emptyMessage(
  narrowed: boolean,
  searchTerm: string | undefined,
  children: ReactNode,
): ReactNode {
  if (narrowed) return noResultsMessage(searchTerm);

  return children ?? "No data";
}

// Read when the last batch takes the button away and the focus comes to it: it always says something.
function loadedSaid(loaded: number, total: number | undefined): string {
  if (total === undefined) return `${loaded} loaded`;

  return `${loaded} of ${total}`;
}

/**
 * What the body of a table shows while its first rows load, in its `empty` slot: a few fading skeleton lines, the
 * header staying in place.
 */
export function DataTableLoadingState({ rows = 3 }: Readonly<{ rows?: number }>): ReactElement {
  return (
    <div className="flex flex-col">
      {/* Said by the table's own live region, already in place: one mounted with its text is often not read. */}
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }, (_item, row) => (
        <div
          key={row}
          aria-hidden
          className="flex flex-col gap-2 py-2 opacity-(--opacity)"
          style={{ "--opacity": 1 - row / (rows * 2) }}
        >
          <Skeleton className="h-2 w-1/3" />
          <Skeleton className="h-2 w-1/5" />
        </div>
      ))}
    </div>
  );
}

/**
 * What the body of a table shows when it has no row, in its `empty` slot. With `searchTerm` or `filtered`, it says
 * nothing matches, and `onReset` offers to clear the search and the filters (`table.reset`).
 */
export function DataTableEmptyState({
  children,
  searchTerm,
  filtered = false,
  onReset,
}: Readonly<{
  children?: ReactNode;
  searchTerm?: string;
  filtered?: boolean;
  onReset?: () => void;
}>): ReactElement {
  const narrowed = filtered || Boolean(searchTerm);

  return (
    <div className="flex flex-col items-center justify-center gap-1 py-4 text-center text-sm text-muted-foreground">
      <div data-slot="data-table-state-message">{emptyMessage(narrowed, searchTerm, children)}</div>
      {narrowed && onReset && (
        <Button variant="ghost" size="sm" onClick={onReset}>
          <XIcon />
          Clear filters
        </Button>
      )}
    </div>
  );
}

/**
 * What the body of a table shows when its rows could not load, in its `empty` slot. `retry` asks again
 * (`query.refetch`); pass `retrying` while it does, and `failure` (`query.errorUpdatedAt`) so a retry that fails again
 * is read aloud again. The retry button stays in place meanwhile, and keeps the focus.
 */
export function DataTableErrorState({
  title,
  children,
  retry,
  retrying = false,
  failure,
}: Readonly<{
  title?: ReactNode;
  children?: ReactNode;
  retry?: () => void;
  retrying?: boolean;
  /** Changes with each failure: the alert is read again, the rest stays as it is. */
  failure?: Key;
}>): ReactElement {
  function failureTitle(): ReactElement {
    return (
      <div className="flex w-full items-center justify-center gap-2 text-sm font-medium">
        <CircleAlertIcon className="size-4 text-muted-foreground" />
        {title ?? "Something went wrong"}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-4 text-center">
      {/* Mounted anew for each failure, alone: an alert is read when it appears. */}
      <div key={failure} role="alert" className="flex w-full flex-col items-center gap-1">
        {failureTitle()}
        {Boolean(children) && <div className="text-sm text-muted-foreground">{children}</div>}
      </div>
      {retry && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1"
          onClick={retry}
          disabled={retrying}
          // Busy, it keeps the focus it had.
          focusableWhenDisabled
        >
          <RefreshCwIcon className={cn(retrying && "animate-spin motion-reduce:animate-none")} />
          Try again
        </Button>
      )}
    </div>
  );
}

/**
 * The footer of a table that loads its rows in batches (`useInfiniteQuery`): how many are loaded out of how many,
 * announced to screen readers, and the button that loads the next batch while there is one.
 */
export function DataTableLoadMore({
  loaded,
  total,
  hasMore,
  loading = false,
  onLoadMore,
}: Readonly<{
  loaded: number;
  total?: number;
  hasMore: boolean;
  loading?: boolean;
  onLoadMore: () => void;
}>): ReactElement {
  const status = useRef<HTMLOutputElement>(null);

  // The last batch takes the button away: the focus it had goes to the count rather than to the page.
  function button(node: HTMLButtonElement | null) {
    return () => {
      if (node !== null && document.activeElement === node)
        queueMicrotask(() => status.current?.focus());
    };
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <output
        ref={status}
        tabIndex={-1}
        className="rounded-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {loadedSaid(loaded, total)}
      </output>
      {hasMore && (
        <Button
          ref={button}
          variant="secondary"
          size="sm"
          disabled={loading}
          focusableWhenDisabled
          onClick={onLoadMore}
        >
          {loading && <Loader2Icon className="animate-spin motion-reduce:animate-none" />}
          Load more
        </Button>
      )}
    </div>
  );
}
