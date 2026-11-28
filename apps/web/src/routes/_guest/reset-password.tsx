import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { ResetPasswordPage, ResetPasswordSearch } from "#/features/identity/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_guest/reset-password")({
  validateSearch: Schema.toStandardSchemaV1(ResetPasswordSearch),
  head: () => ({ meta: [{ title: pageTitle("Choose a new password") }] }),
  component: ResetPasswordPage,
});
