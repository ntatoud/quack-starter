import { useNavigate, useRouter } from "@tanstack/react-router";

import { useDataTable } from "@quack/ui/data-table";
import type {
  DataTableFilterKey,
  DataTableFiltersOf,
  DataTableSorting,
  DataTableStateValue,
  DataTableStore,
} from "@quack/ui/data-table";
import { inBackground } from "#/lib/in-background.ts";

/**
 * `useDataTable` with its state in the URL: `search` is what the route's `validateSearch` answered
 * (`Route.useSearch()`), and every change of the table navigates. Its pages are links.
 */
export function useRouterDataTable<
  S extends DataTableStateValue,
  const Filters extends DataTableFiltersOf<S> = object,
>({
  search,
  ...options
}: {
  search: S;
  defaultSorting: DataTableSorting<NonNullable<S["orderBy"]>>;
  defaultPageSize?: number;
  filters?: Filters & Record<Exclude<keyof Filters, DataTableFilterKey<S>>, never>;
}) {
  const router = useRouter();
  const navigate = useNavigate();

  // The router types a search by route; this store keeps the route it is on, whose search is `S`.
  const to = (next: (state: S) => S, replace?: boolean) =>
    ({
      to: ".",
      search: (current: S) => next(current),
      replace,
      resetScroll: false,
    }) as never;

  const store: DataTableStore<S> = {
    state: search,
    update: (next, how) => {
      inBackground(navigate(to(next, how?.replace)));
    },
    link: (next) => ({
      href: router.buildLocation(to(next)).href,
      onClick: (event) => {
        // A click with a modifier, or another button, opens the link where the browser says.
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        inBackground(navigate(to(next)));
      },
    }),
  };

  return useDataTable<S, Filters>({ store, ...options });
}
