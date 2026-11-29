import type { DataTableController } from "@quack/ui/data-table";
import { defaultPageSize } from "@quack/contracts/pagination/paginated";

import { useRouterDataTable } from "#/features/users/lib/use-router-data-table.ts";
import { usersFilters } from "#/features/users/lib/users-filters.ts";
import { defaultUsersSorting } from "#/features/users/lib/users-search.ts";
import type { UsersSearch } from "#/features/users/lib/users-search.ts";

export function useUsersTable(
  search: UsersSearch,
): DataTableController<UsersSearch, typeof usersFilters> {
  return useRouterDataTable({
    defaultPageSize,
    defaultSorting: defaultUsersSorting,
    filters: usersFilters,
    search,
  });
}

export type UsersTable = ReturnType<typeof useUsersTable>;
