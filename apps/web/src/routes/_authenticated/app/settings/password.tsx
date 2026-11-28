import { createFileRoute } from "@tanstack/react-router";

import { pageTitle } from "#/features/layout/page-title.ts";
import { PasswordChangeForm } from "#/features/password-change/password-change-form.tsx";

export const Route = createFileRoute("/_authenticated/app/settings/password")({
  head: () => ({ meta: [{ title: pageTitle("Password", "Settings") }] }),
  component: PasswordChangeForm,
});
