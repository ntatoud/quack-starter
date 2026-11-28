import { createFileRoute } from "@tanstack/react-router";

import { pageTitle } from "#/features/layout/index.ts";
import { UserPage } from "#/features/users/index.ts";

export const Route = createFileRoute("/_authenticated/admin/users/$id")({
  head: () => ({ meta: [{ title: pageTitle("User", "Users") }] }),
  component: UserPage,
});
