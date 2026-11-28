import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { UsersPage, UsersSearch } from "#/features/users/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_authenticated/admin/users/")({
  validateSearch: Schema.toStandardSchemaV1(UsersSearch),
  head: () => ({ meta: [{ title: pageTitle("Users") }] }),
  component: UsersPage,
});
