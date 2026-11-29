import { Team } from "@quack/contracts/identity/profile";
import { Role, UserStatus } from "@quack/contracts/identity/user";
import { defaultPageSize } from "@quack/contracts/pagination/paginated";
import { UserOrder } from "@quack/contracts/users/users-api";
import { Schema } from "effect";

import { dataTableSearchSchema } from "#/features/users/lib/search-schema.ts";
import type { DataTableSearch } from "#/features/users/lib/search-schema.ts";

export const usersPageSizes = [10, defaultPageSize, 50, 100] as const;

export const defaultUsersSorting = { column: "email", direction: "asc" } as const;

export const UsersSearch = dataTableSearchSchema({
  columns: UserOrder.literals,
  filters: { onboarded: Schema.Boolean, role: Role, status: UserStatus, team: Team },
  pageSizes: usersPageSizes,
});

export type UsersSearch = DataTableSearch<typeof UsersSearch>;
