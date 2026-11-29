import type { UserId } from "@quack/contracts/identity/user";
import type { UserListQuery } from "@quack/contracts/users/users-api";
import { keepPreviousData } from "@tanstack/react-query";
import type { Types } from "effect";

import type { UsersTable } from "#/features/users/lib/users-table.ts";
import { api } from "#/lib/api.ts";

export function usersQueryOptions({
  state,
  page,
  pageSize,
  sorting,
}: UsersTable): ReturnType<typeof api.users.list.queryOptions> {
  const search = state.search?.trim() ?? "";

  // A filter that is not set stays out of the query, since an absent property is not an `undefined` one.
  const query: Types.Mutable<UserListQuery> = {
    dir: sorting.direction,
    orderBy: sorting.column,
    page,
    pageSize,
  };

  if (search !== "") query.search = search;

  if (state.status !== undefined) query.status = state.status;

  if (state.role !== undefined) query.role = state.role;

  if (state.team !== undefined) query.team = state.team;

  if (state.onboarded !== undefined) query.onboarded = state.onboarded;

  return api.users.list.queryOptions({
    input: { query },
    placeholderData: keepPreviousData,
  });
}

export function userQueryOptions(id: UserId): ReturnType<typeof api.users.get.queryOptions> {
  return api.users.get.queryOptions({ input: { params: { id } } });
}
