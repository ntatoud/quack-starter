import { createFileRoute } from "@tanstack/react-router";

import { redirectNow } from "#/lib/redirect-now.ts";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    redirectNow({ to: "/app" });
  },
});
