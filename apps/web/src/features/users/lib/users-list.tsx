import type { User } from "@quack/contracts/identity/user";
import { Button } from "@quack/ui/components/button";
import {
  DataTable,
  DataTableColumnVisibility,
  DataTableEmptyState,
  DataTableErrorState,
  DataTableLoadingState,
  DataTablePagination,
  DataTableToolbar,
} from "@quack/ui/data-table";
import type { RowLinkProps } from "@quack/ui/data-table";
import { matchQuery } from "@quack/ui-state/ui-state";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import type { ReactNode, ReactElement } from "react";

import { usersColumns } from "#/features/users/lib/users-columns.tsx";
import { userLabel } from "#/features/users/lib/full-name.ts";
import { usersQueryOptions } from "#/features/users/lib/users-query.ts";
import { usersPageSizes } from "#/features/users/lib/users-search.ts";
import type { UsersTable } from "#/features/users/lib/users-table.ts";
import { inBackground } from "#/lib/in-background.ts";

function userLink(user: User, props: RowLinkProps) {
  return (
    <Link
      to="/admin/users/$id"
      params={{ id: user.id }}
      aria-label={userLabel(user)}
      aria-hidden={props["aria-hidden"]}
      className={props.className}
      data-slot={props["data-slot"]}
      tabIndex={props.tabIndex}
    />
  );
}

// Every state renders it, so the table stays mounted, and keeps the focus, from one to the next.
function UsersRows({
  table,
  columns,
  data,
  empty,
  total,
  busy,
  refreshFailed = false,
  refreshing,
  onRefresh,
}: {
  table: UsersTable;
  columns: ReturnType<typeof usersColumns>;
  data: readonly User[];
  empty: ReactNode;
  total?: number;
  busy: boolean;
  refreshFailed?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <>
      {refreshFailed && (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
          <span>Could not refresh the users.</span>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-sm"
            disabled={refreshing}
            onClick={onRefresh}
          >
            Try again
          </Button>
        </p>
      )}
      <DataTable
        table={table}
        columns={columns}
        data={data}
        getRowId={(user) => user.id}
        label="Users"
        busy={busy}
        empty={empty}
        rowLink={userLink}
        footer={
          total !== undefined && (
            <DataTablePagination
              table={table}
              total={total}
              results={`${total} ${total === 1 ? "user" : "users"}${table.isFiltered ? " found" : ""}`}
              pageSizes={usersPageSizes}
              busy={busy}
              aria-label="Pages of users"
            />
          )
        }
      />
    </>
  );
}

function UsersTableOf({
  table,
  columns,
}: {
  table: UsersTable;
  columns: ReturnType<typeof usersColumns>;
}) {
  const users = useQuery(usersQueryOptions(table));

  function retry() {
    inBackground(users.refetch());
  }

  return matchQuery(users, {
    Error: () => (
      <UsersRows
        table={table}
        columns={columns}
        busy={users.isPlaceholderData}
        refreshing={users.isFetching}
        onRefresh={retry}
        data={[]}
        empty={
          <DataTableErrorState
            title="Could not load the users"
            retry={retry}
            retrying={users.isFetching}
            failure={users.errorUpdatedAt}
          >
            Check your connection and try again.
          </DataTableErrorState>
        }
      />
    ),
    Pending: () => (
      <UsersRows
        table={table}
        columns={columns}
        busy={users.isPlaceholderData}
        refreshing={users.isFetching}
        onRefresh={retry}
        data={[]}
        empty={<DataTableLoadingState />}
      />
    ),
    Success: ({ data: { items, total }, refreshError }) => (
      <UsersRows
        table={table}
        columns={columns}
        busy={users.isPlaceholderData}
        refreshing={users.isFetching}
        onRefresh={retry}
        data={items}
        total={total}
        refreshFailed={Option.isSome(refreshError)}
        empty={
          <DataTableEmptyState
            searchTerm={table.state.search?.trim() ?? ""}
            filtered={table.isFiltered}
            onReset={() => {
              table.reset();
            }}
          >
            No users
          </DataTableEmptyState>
        }
      />
    ),
  });
}

export function UsersList({ table }: { table: UsersTable }): ReactElement {
  const users = useQuery(usersQueryOptions(table));
  // Relative dates count from when the page was fetched: the render stays pure, and they read the same until the next fetch.
  const columns = usersColumns(new Date(users.dataUpdatedAt));

  return (
    <>
      <DataTableToolbar
        table={table}
        search={{
          "aria-label": "Search users by name or email",
          maxLength: 254,
          placeholder: "Search by name or email",
        }}
      >
        <DataTableColumnVisibility table={table} columns={columns} />
      </DataTableToolbar>
      <UsersTableOf table={table} columns={columns} />
    </>
  );
}
