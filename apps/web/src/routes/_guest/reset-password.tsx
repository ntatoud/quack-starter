import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { ResetPasswordPage, ResetPasswordSearch } from "#/features/identity/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_guest/reset-password")({
  component: ResetPasswordPage,
  head: () => ({ meta: [{ title: pageTitle("Choose a new password") }] }),
  validateSearch: Schema.toStandardSchemaV1(ResetPasswordSearch),
});
