import { createFileRoute } from "@tanstack/react-router";

import { EmailSettingsPage } from "#/features/email-change/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_authenticated/app/settings/email")({
  head: () => ({ meta: [{ title: pageTitle("Email", "Settings") }] }),
  component: EmailSettingsPage,
});
