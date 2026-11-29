import { createFileRoute } from "@tanstack/react-router";

import { PasswordResetRequestPage } from "#/features/identity/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_guest/forgot-password")({
  component: PasswordResetRequestPage,
  head: () => ({ meta: [{ title: pageTitle("Reset your password") }] }),
});
