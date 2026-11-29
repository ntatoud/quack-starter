import { createFileRoute } from "@tanstack/react-router";

import { GrantsList } from "#/features/grants/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_authenticated/app/settings/ai-clients")({
  component: GrantsList,
  head: () => ({ meta: [{ title: pageTitle("AI Clients", "Settings") }] }),
});
