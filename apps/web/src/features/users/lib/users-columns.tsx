import type { User } from "@quack/contracts/identity/user";
import type { DataTableColumnFor } from "@quack/ui/data-table";

import {
  CountryCell,
  DateCell,
  NameCell,
  OnboardedCell,
  RoleBadge,
  StatusBadge,
  TimeAgoCell,
} from "#/features/users/lib/users-cells.tsx";
import { labelOf } from "#/features/users/lib/users-filters.ts";
import type { UsersSearch } from "#/features/users/lib/users-search.ts";

/** `now` is what a relative date counts from. */
export function usersColumns(now: Date): readonly DataTableColumnFor<User, UsersSearch>[] {
  return [
    {
      cell: ({ row }) => <NameCell user={row.original} />,
      filter: "search",
      id: "name",
      sortable: true,
      title: "Name",
    },
    { accessorKey: "email", filter: "search", id: "email", sortable: true, title: "Email" },
    {
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
      filter: "status",
      id: "status",
      sortable: true,
      title: "Status",
    },
    {
      cell: ({ row }) => <RoleBadge role={row.original.role} />,
      filter: "role",
      id: "role",
      sortable: true,
      title: "Role",
    },
    {
      cell: ({ row: { original } }) => {
        const team = original.profile?.team ?? null;

        if (team === null) return null;

        return labelOf("team", team);
      },
      filter: "team",
      id: "team",
      sortable: true,
      title: "Team",
    },
    {
      cell: ({ row: { original } }) => {
        if (original.profile === null) return null;

        return (
          <span className="block max-w-48 truncate" title={original.profile.jobTitle}>
            {original.profile.jobTitle}
          </span>
        );
      },
      id: "jobTitle",
      title: "Job title",
    },
    {
      cell: ({ row: { original } }) => {
        const country = original.profile?.country ?? null;

        if (country === null) return null;

        return <CountryCell code={country} />;
      },
      id: "country",
      sortable: true,
      title: "Country",
    },
    {
      cell: ({ row }) => <OnboardedCell date={row.original.onboardedAt} />,
      filter: "onboarded",
      id: "onboardedAt",
      sortable: true,
      title: "Onboarded",
    },
    {
      cell: ({ row }) => <DateCell date={row.original.createdAt} />,
      id: "createdAt",
      sortable: true,
      title: "Created",
    },
    {
      cell: ({ row }) => <TimeAgoCell date={row.original.lastSignInAt} now={now} />,
      id: "lastSignInAt",
      sortable: true,
      title: "Last sign-in",
    },
  ];
}
