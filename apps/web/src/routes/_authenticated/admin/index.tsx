import { createFileRoute } from "@tanstack/react-router";

import { redirectNow } from "#/lib/redirect-now.ts";

export const Route = createFileRoute("/_authenticated/admin/")({
  beforeLoad: () => {
    redirectNow({ to: "/admin/users" });
  },
});
