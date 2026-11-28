import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { ConfirmEmailPage } from "#/features/email-change/index.ts";
import { ConfirmEmailSearch } from "#/features/email-change/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_link/confirm-email")({
  validateSearch: Schema.toStandardSchemaV1(ConfirmEmailSearch),
  head: () => ({ meta: [{ title: pageTitle("Confirm your new email") }] }),
  component: ConfirmEmailPage,
});
