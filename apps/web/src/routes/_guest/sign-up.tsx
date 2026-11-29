import { createFileRoute } from "@tanstack/react-router";

import { SignUpPage } from "#/features/identity/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_guest/sign-up")({
  component: SignUpPage,
  head: () => ({ meta: [{ title: pageTitle("Sign up") }] }),
});
