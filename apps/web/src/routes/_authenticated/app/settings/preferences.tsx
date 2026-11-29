import { createFileRoute } from "@tanstack/react-router";

import { pageTitle } from "#/features/layout/index.ts";
import { PreferencesSettingsPage } from "#/features/preferences/index.ts";

export const Route = createFileRoute("/_authenticated/app/settings/preferences")({
  component: PreferencesSettingsPage,
  head: () => ({ meta: [{ title: pageTitle("Preferences", "Settings") }] }),
});
