import { createFileRoute } from "@tanstack/react-router";

import { pageTitle } from "#/features/layout/index.ts";
import { TodosPage } from "#/features/todos/index.ts";

export const Route = createFileRoute("/_authenticated/app/")({
  component: TodosPage,
  head: () => ({ meta: [{ title: pageTitle("Todos") }] }),
});
