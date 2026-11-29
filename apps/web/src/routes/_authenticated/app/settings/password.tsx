import { createFileRoute } from "@tanstack/react-router";

import { pageTitle } from "#/features/layout/index.ts";
import { PasswordChangeForm } from "#/features/password-change/index.ts";

export const Route = createFileRoute("/_authenticated/app/settings/password")({
  component: PasswordChangeForm,
  head: () => ({ meta: [{ title: pageTitle("Password", "Settings") }] }),
});
