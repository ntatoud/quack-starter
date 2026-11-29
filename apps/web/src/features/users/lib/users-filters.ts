import { booleanFilter, selectFilter } from "@quack/ui/data-table";

import type { UsersSearch } from "#/features/users/lib/users-search.ts";
import { teamOptions } from "#/features/users/lib/team-options.ts";

type UsersFilterOptions = {
  readonly [Key in UsersFilterKey]: readonly {
    readonly value: NonNullable<UsersSearch[Key]>;
    readonly label: string;
  }[];
};

const usersFilterOptions: UsersFilterOptions = {
  role: [
    { label: "Admin", value: "admin" },
    { label: "User", value: "user" },
  ],
  status: [
    { label: "Active", value: "active" },
    { label: "Invited", value: "invited" },
    { label: "Suspended", value: "suspended" },
  ],
  team: teamOptions,
};

export type UsersFilterKey = "status" | "role" | "team";

export function labelOf<Key extends UsersFilterKey>(
  key: Key,
  value: NonNullable<UsersSearch[Key]>,
): string {
  return usersFilterOptions[key].find((option) => option.value === value)?.label ?? value;
}

export const usersFilters = {
  onboarded: booleanFilter({ title: "Onboarded" }),
  role: selectFilter({ options: usersFilterOptions.role, title: "Role" }),
  status: selectFilter({ options: usersFilterOptions.status, title: "Status" }),
  team: selectFilter({ options: usersFilterOptions.team, title: "Team" }),
};
