import { createFileRoute } from "@tanstack/react-router";

import { pageTitle } from "#/features/layout/index.ts";
import { SettingsHome } from "#/features/settings/index.ts";

export const Route = createFileRoute("/_authenticated/app/settings/")({
  component: SettingsHome,
  head: () => ({ meta: [{ title: pageTitle("Settings") }] }),
});
