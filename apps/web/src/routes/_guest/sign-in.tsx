import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { SignInPage, SignInSearch } from "#/features/identity/index.ts";
import { pageTitle } from "#/features/layout/index.ts";

export const Route = createFileRoute("/_guest/sign-in")({
  component: SignInPage,
  head: () => ({ meta: [{ title: pageTitle("Sign in") }] }),
  validateSearch: Schema.toStandardSchemaV1(SignInSearch),
});
