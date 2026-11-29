import { useNavigate, useRouter } from "@tanstack/react-router";

import { useDataTable } from "@quack/ui/data-table";
import type {
  DataTableController,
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
  State extends DataTableStateValue,
  const Filters extends DataTableFiltersOf<State> = object,
>({
  search,
  ...options
}: Readonly<{
  search: State;
  defaultSorting: DataTableSorting<NonNullable<State["orderBy"]>>;
  defaultPageSize?: number;
  filters?: Filters & Record<Exclude<keyof Filters, DataTableFilterKey<State>>, never>;
}>): DataTableController<State, Filters> {
  const router = useRouter();
  const navigate = useNavigate();

  // The router types a search by route; this store keeps the route it is on, whose search is `State`.
  function to(next: (state: State) => State, replace?: boolean): never {
    return {
      replace,
      resetScroll: false,
      search: (current: State) => next(current),
      to: ".",
    } as never;
  }

  const store: DataTableStore<State> = {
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
    state: search,
    update: (next, how) => {
      inBackground(navigate(to(next, how?.replace)));
    },
  };

  return useDataTable<State, Filters>({ store, ...options });
}
