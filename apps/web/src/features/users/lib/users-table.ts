import { defaultPageSize } from "@quack/contracts/pagination/paginated";

import { useRouterDataTable } from "#/features/users/lib/use-router-data-table.ts";
import { usersFilters } from "#/features/users/lib/users-filters.ts";
import { defaultUsersSorting } from "#/features/users/lib/users-search.ts";
import type { UsersSearch } from "#/features/users/lib/users-search.ts";

export const useUsersTable = (search: UsersSearch) =>
  useRouterDataTable({
    search,
    defaultSorting: defaultUsersSorting,
    defaultPageSize,
    filters: usersFilters,
  });

export type UsersTable = ReturnType<typeof useUsersTable>;
