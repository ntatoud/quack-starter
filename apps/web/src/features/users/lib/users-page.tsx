import type { ReactElement } from "react";
import { useSearch } from "@tanstack/react-router";

import { PageContent, PageHeader } from "#/features/layout/index.ts";
import { UsersList } from "#/features/users/lib/users-list.tsx";
import { useUsersTable } from "#/features/users/lib/users-table.ts";

export function UsersPage(): ReactElement {
  const table = useUsersTable(useSearch({ from: "/_authenticated/admin/users/" }));

  return (
    <div className="flex h-svh flex-col">
      <PageHeader title="Users" />
      <PageContent className="min-h-0 flex-1">
        <UsersList table={table} />
      </PageContent>
    </div>
  );
}
