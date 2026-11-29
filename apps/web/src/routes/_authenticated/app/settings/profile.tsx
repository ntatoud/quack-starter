import { createFileRoute } from "@tanstack/react-router";

import { pageTitle } from "#/features/layout/index.ts";
import { ProfileSettingsPage } from "#/features/profile/index.ts";

export const Route = createFileRoute("/_authenticated/app/settings/profile")({
  component: ProfileSettingsPage,
  head: () => ({ meta: [{ title: pageTitle("Profile", "Settings") }] }),
});
