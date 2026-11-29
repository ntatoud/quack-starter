import type { ReactElement } from "react";
import { UserId } from "@quack/contracts/identity/user";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouteContext } from "@tanstack/react-router";

import { PageContent, PageHeader, usePageTitle } from "#/features/layout/index.ts";
import { UserDetails } from "#/features/users/lib/user-details.tsx";
import { userQueryOptions } from "#/features/users/lib/users-query.ts";
import { userLabel } from "#/features/users/lib/full-name.ts";

export function UserPage(): ReactElement {
  const id = UserId.make(useParams({ from: "/_authenticated/admin/users/$id" }).id);
  const { currentUser } = useRouteContext({ from: "/_authenticated/admin/users/$id" });
  const user = useQuery(userQueryOptions(id));
  const name = user.data && userLabel(user.data);
  usePageTitle(name, "Users");

  return (
    <>
      <PageHeader
        title={name ?? "User"}
        trail={[{ label: "Users", to: "/admin/users" }]}
        back={{ fallback: "/admin/users" }}
      />
      <PageContent className="max-w-3xl gap-8">
        <UserDetails id={id} canChange={id !== currentUser.id} />
      </PageContent>
    </>
  );
}
