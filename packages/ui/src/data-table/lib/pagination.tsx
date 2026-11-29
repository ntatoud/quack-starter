import { useEffect, useEffectEvent, useId, useRef } from "react";
import type { ComponentProps, MouseEvent, ReactElement, RefCallback } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { AnchorButton } from "@quack/ui/components/anchor-button";
import { Button } from "@quack/ui/components/button";
import type { DataTableLink } from "#/data-table/lib/state.ts";
import { PageGap } from "#/data-table/lib/page-gap.tsx";
import { PageSizeControl } from "#/data-table/lib/page-size-control.tsx";

// A callback ref that takes either element fits the ref of a button and of an anchor alike.
type PageControlProps = Pick<
  ComponentProps<typeof AnchorButton>,
  "aria-current" | "aria-label" | "children" | "className" | "disabled" | "size" | "variant"
> & {
  ref?: RefCallback<HTMLAnchorElement | HTMLButtonElement> | undefined;
  link: DataTableLink | undefined;
  onGo: () => void;
  onActivate: (event: MouseEvent) => void;
};

// A link where the table has addresses (the URL), a button where it has none (memory).
function PageControl({
  link,
  onGo,
  onActivate,
  disabled = false,
  ref,
  variant,
  size,
  className,
  children,
  ...props
}: Readonly<PageControlProps>): ReactElement {
  if (link === undefined)
    return (
      <Button
        {...props}
        ref={ref}
        variant={variant}
        size={size}
        className={className}
        disabled={disabled}
        onClick={(event) => {
          onActivate(event);
          onGo();
        }}
      >
        {children}
      </Button>
    );

  return (
    <AnchorButton
      {...props}
      ref={ref}
      variant={variant}
      size={size}
      className={className}
      disabled={disabled}
      href={link.href}
      onClick={(event) => {
        onActivate(event);
        link.onClick(event);
      }}
    >
      {children}
    </AnchorButton>
  );
}

// The size of the state stays offered, though the list lacks it: the select shows what the table shows.
function offeredSizes(pageSizes: readonly number[], pageSize: number): readonly number[] {
  if (pageSizes.includes(pageSize)) return pageSizes;

  return [...pageSizes, pageSize].sort((first, second) => first - second);
}

function PageSizeSelect({
  pageSize,
  pageSizes,
  onPageSizeChange,
}: Readonly<{
  pageSize: number;
  pageSizes: readonly number[];
  onPageSizeChange: (size: number) => void;
}>): ReactElement {
  const id = useId();
  const sizes = offeredSizes(pageSizes, pageSize);

  return (
    <div className="flex items-center gap-2">
      {/* Hidden from sight in a narrow footer: the select keeps it as its name. */}
      <span id={id} className="sr-only whitespace-nowrap text-muted-foreground @sm:not-sr-only">
        Rows per page
      </span>
      <PageSizeControl
        labelId={id}
        pageSize={pageSize}
        sizes={sizes}
        onPageSizeChange={onPageSizeChange}
      />
    </div>
  );
}

/** How many pages `total` rows fill: one at least, and one for a count that is not a number (an API that lacks it). */
export function pageCount(total: number, pageSize: number): number {
  if (Number.isFinite(total) && total > 0 && pageSize > 0) return Math.ceil(total / pageSize);

  return 1;
}

/** The first page, the last, the current one and `siblings` on each side of it, with a gap where pages are left out. */
export function pagesAround(
  page: number,
  pages: number,
  siblings = 1,
): readonly (number | "gap-before" | "gap-after")[] {
  const around = Array.from(
    { length: siblings * 2 + 1 },
    (_item, index) => page - siblings + index,
  );

  const shown = [...new Set([1, ...around, pages])]
    .filter((pageNumber) => pageNumber >= 1 && pageNumber <= pages)
    .sort((first, second) => first - second);

  return shown.flatMap((pageNumber, index) => {
    // The first page follows no gap.
    const gap = pageNumber - (shown[index - 1] ?? pageNumber - 1) - 1;

    if (gap === 0) return [pageNumber];

    if (gap === 1) return [pageNumber - 1, pageNumber];

    if (pageNumber <= page) return ["gap-before" as const, pageNumber];

    return ["gap-after" as const, pageNumber];
  });
}

export interface PageNavigation {
  readonly pageLink: (page: number) => DataTableLink | undefined;
  readonly goToPage: (page: number, options?: { readonly replace?: boolean }) => void;
}

export type PaginationProps = {
  /** What `useDataTable` answers. */
  table: PageNavigation & {
    readonly page: number;
    readonly pageSize: number;
    readonly setPageSize?: (size: number) => void;
  };
  /** The page sizes offered in a "Rows per page" select: none, no select. */
  pageSizes?: readonly number[];
  /** How many rows match, announced with the page: "37 users". */
  results?: string;
  /**
   * True while the count is not the one of the rows asked for, as with `placeholderData`: a page past the last then
   * stays, since the count may grow.
   */
  busy?: boolean;
  "aria-label": string;
} & (
  | {
      /** How many rows match, on every page: the pages follow from it and `table.pageSize`. */
      total: number;
      pages?: never;
    }
  | {
      /** How many pages there are, for an API that counts them. */
      pages: number;
      total?: never;
    }
);

/**
 * The pages of a table, in the footer of `DataTable`: links when its store has addresses, buttons otherwise. A page
 * past the last, from an old link or once its rows are deleted, gives way to the last one, in place in the history.
 * Render it once the count is known: before the first rows load, there is no last page to go back to.
 */
export function DataTablePagination({
  table: { page, pageLink, goToPage, pageSize, setPageSize },
  pageSizes,
  results,
  busy = false,
  "aria-label": label,
  ...count
}: Readonly<PaginationProps>): ReactElement {
  function lastPage(): number {
    if (count.total !== undefined) return pageCount(count.total, pageSize);

    if (Number.isFinite(count.pages)) return Math.max(1, count.pages);

    return 1;
  }

  const pages = lastPage();

  // The current page shows in two lists, one for narrow footers: the one shown takes the focus.
  const currentLinks = useRef(new Set<HTMLAnchorElement | HTMLButtonElement>());

  function currentLink(node: HTMLAnchorElement | HTMLButtonElement | null) {
    if (node !== null) {
      currentLinks.current.add(node);
    }

    return () => {
      if (node !== null) {
        currentLinks.current.delete(node);
      }
    };
  }

  // Previous or Next, disabled once it reaches its end, can no longer hold the focus it had.
  const refocusOn = useRef<number | null>(null);
  useEffect(() => {
    const target = refocusOn.current;
    refocusOn.current = null;

    if (target !== page) return;
    [...currentLinks.current].find((link) => link.checkVisibility())?.focus();
  }, [page]);

  // Replaced, not pushed: Back does not lead to the page that was not there.
  const clamp = useEffectEvent((last: number) => {
    goToPage(last, { replace: true });
  });

  useEffect(() => {
    if (!busy && page > pages) clamp(pages);
  }, [busy, page, pages]);

  function to(
    target: number,
    keepFocus = false,
  ): Pick<PageControlProps, "link" | "onActivate" | "onGo"> {
    return {
      link: pageLink(target),
      onActivate: (event: MouseEvent) => {
        // A click with a modifier opens another tab and leaves this page where it is.
        if (
          keepFocus &&
          event.button === 0 &&
          !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        )
          refocusOn.current = target;
      },
      onGo: () => {
        goToPage(target);
      },
    };
  }

  const previous = Math.min(page - 1, pages);
  const next = page + 1;

  function currentPage(): ReactElement {
    return (
      <PageControl
        {...to(page)}
        ref={currentLink}
        aria-current="page"
        variant="secondary"
        size="number"
        aria-label={`Page ${page}`}
      >
        {page}
      </PageControl>
    );
  }

  function pageControl(pageNumber: number): ReactElement {
    if (pageNumber === page) return currentPage();

    return (
      <PageControl
        {...to(pageNumber)}
        variant="ghost"
        size="number"
        aria-label={`Page ${pageNumber}`}
      >
        {pageNumber}
      </PageControl>
    );
  }

  function pageList(siblings: number, className: string): ReactElement {
    return (
      <ul className={className}>
        {pagesAround(page, pages, siblings).map((pageNumber) => {
          if (pageNumber === "gap-before" || pageNumber === "gap-after")
            return <PageGap key={pageNumber} />;

          return <li key={pageNumber}>{pageControl(pageNumber)}</li>;
        })}
      </ul>
    );
  }

  function previousButton(): ReactElement {
    return (
      <PageControl
        variant="ghost"
        size="sm"
        {...to(previous, previous === 1)}
        disabled={previous < 1}
      >
        <ChevronLeftIcon className="rtl:rotate-180" />
        {/* Named by the text it shows, hidden only from sight in a narrow footer: voice control says what it sees. */}
        <span className="sr-only @md:not-sr-only">Previous</span>
      </PageControl>
    );
  }

  function nextButton(): ReactElement {
    return (
      <PageControl variant="ghost" size="sm" {...to(next, next === pages)} disabled={page >= pages}>
        <span className="sr-only @md:not-sr-only">Next</span>
        <ChevronRightIcon className="rtl:rotate-180" />
      </PageControl>
    );
  }

  // A narrow footer keeps the first, current and last pages only; the narrowest, the current one, the count
  // beside it telling how many there are.
  function currentPageOnly(): ReactElement {
    return <span className="flex @xs:hidden">{currentPage()}</span>;
  }

  return (
    // One line where it fits: the count at the start, the controls at the end, which wrap below it when it does not.
    <div
      data-slot="data-table-pagination"
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <p aria-live="polite" className="shrink-0 text-muted-foreground">
        {`Page ${page} of ${pages}`}
        {results !== undefined && `, ${results}`}
      </p>
      <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-x-4 gap-y-2">
        {pageSizes !== undefined && setPageSize !== undefined && (
          <PageSizeSelect
            pageSize={pageSize}
            pageSizes={pageSizes}
            onPageSizeChange={setPageSize}
          />
        )}
        <nav
          aria-label={label}
          // Wrapped onto a line of its own, it stays at the end, as on a wide footer.
          className="ms-auto flex max-w-full items-center gap-1"
        >
          {previousButton()}
          {currentPageOnly()}
          {pageList(0, "hidden items-center gap-1 @xs:flex @sm:hidden")}
          {pageList(1, "hidden items-center gap-1 @sm:flex")}
          {nextButton()}
        </nav>
      </div>
    </div>
  );
}
