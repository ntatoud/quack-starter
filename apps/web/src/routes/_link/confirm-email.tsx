import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { ConfirmEmailPage, ConfirmEmailSearch } from "#/features/email-change/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_link/confirm-email")({
  component: ConfirmEmailPage,
  head: () => ({ meta: [{ title: pageTitle("Confirm your new email") }] }),
  validateSearch: Schema.toStandardSchemaV1(ConfirmEmailSearch),
});
