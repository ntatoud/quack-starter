import type { ReactElement, ReactNode } from "react";
import { LoaderCircleIcon, RotateCwIcon } from "lucide-react";

import { MenuItem, MenuSeparator } from "@quack/ui/components/menu";

/**
 * Whether the options are still to come: loading with none yet, or after an error. A refetch of options already
 * there, in the background, holds nothing back.
 */
function awaited(status: DataTableOptionsStatus, count: number): boolean {
  return status.loading === true && (count === 0 || status.error !== undefined);
}

function countSaid(count: number): string {
  if (count === 1) return "1 option";

  return `${count} options`;
}

function phaseOf(status: DataTableOptionsStatus, count: number): "failed" | "loaded" | "loading" {
  if (awaited(status, count)) {
    return "loading";
  }

  if (status.error !== undefined) return "failed";

  return "loaded";
}

function retryAction(loading: boolean | undefined, retry: () => void): ReactElement {
  if (loading === true)
    return (
      <MenuItem disabled>
        <LoaderCircleIcon className="animate-spin text-muted-foreground motion-reduce:animate-none" />
        Trying again…
      </MenuItem>
    );

  return (
    <MenuItem
      closeOnSelect={false}
      onSelect={() => {
        retry();
      }}
    >
      <RotateCwIcon className="text-muted-foreground" />
      Try again
    </MenuItem>
  );
}

export interface DataTableFilterOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  /** How many rows hold it, shown next to its label. */
  readonly count?: number | undefined;
}

/** The label of `value` among `options`, or `undefined` when they do not hold it. */
export function labelOf(
  options: readonly DataTableFilterOption<string>[],
  value: string,
): string | undefined {
  return options.find((option) => option.value === value)?.label;
}

/** Where options that a request loads stand: on their way, or failed with a way to ask again. */
export interface DataTableOptionsStatus {
  /**
   * True while the options are on their way, a retry after an error included: a failed TanStack Query keeps its
   * error while it fetches again, so pass `isFetching`, not `isPending`.
   */
  readonly loading?: boolean | undefined;
  readonly error?: { readonly retry: () => void } | undefined;
}

/** A value the options do not hold: not loaded yet, failed to load, or gone since the URL was written. */
export function UnknownValue({
  value,
  status,
  count,
}: Readonly<{
  value: string;
  status: DataTableOptionsStatus;
  /** How many options there are. */
  count: number;
}>): ReactNode {
  const reason = {
    failed: "could not load",
    loaded: "not an option",
    loading: "loading",
  }[phaseOf(status, count)];

  return (
    <span className="text-muted-foreground italic">
      {value}
      <span className="sr-only"> ({reason})</span>
    </span>
  );
}

export function OptionCount({ count }: Readonly<{ count: number | undefined }>): ReactNode {
  if (count === undefined) return null;

  return <span className="ms-auto ps-3 text-xs text-muted-foreground tabular-nums">{count}</span>;
}

/** The item that clears a filter of options, below them. */
export function ClearOptionsItem({ onClear }: Readonly<{ onClear: () => void }>): ReactElement {
  return (
    <>
      <MenuSeparator />
      <MenuItem onSelect={onClear}>Clear</MenuItem>
    </>
  );
}

/** What a menu of options shows above them while they load, once they failed, or when there are none. */
export function OptionsStatusItems({
  status,
  count,
}: Readonly<{
  status: DataTableOptionsStatus;
  /** How many options there are. */
  count: number;
}>): ReactNode {
  const empty = count === 0;
  const { error } = status;

  if (error !== undefined)
    return (
      <>
        <MenuItem disabled>Could not load the options</MenuItem>
        {retryAction(status.loading, error.retry)}
        {!empty && <MenuSeparator />}
      </>
    );

  if (status.loading === true && empty)
    return (
      <MenuItem disabled>
        <LoaderCircleIcon className="animate-spin text-muted-foreground motion-reduce:animate-none" />
        Loading…
      </MenuItem>
    );

  if (empty) return <MenuItem disabled>No options</MenuItem>;

  return null;
}

/**
 * What a filter of options says aloud as they load, arrive, or fail: the item that asked again goes away with the
 * error. Outside the menu, which holds menu items only.
 */
export function OptionsAnnouncement({
  status,
  count,
  open,
}: Readonly<{
  status: DataTableOptionsStatus;
  count: number;
  /** Whether the menu is open: a closed one has nothing to say. */
  open: boolean;
}>): ReactElement {
  const announcement = {
    failed: "Could not load the options",
    loaded: countSaid(count),
    loading: "Loading the options",
  }[phaseOf(status, count)];

  return (
    // Mounted while closed too, empty: a live region already in place is the one screen readers follow.
    <output className="sr-only">{open && announcement}</output>
  );
}
