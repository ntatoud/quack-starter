import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { redirectTarget, SignInSearch } from "#/features/identity/index.ts";
import { GuestLayout } from "#/features/layout/index.ts";
import { redirectNow } from "#/lib/redirect-now.ts";

export const Route = createFileRoute("/_guest")({
  // A signed-in visitor has nothing to do on these pages. Also what leads away once a sign-in or a sign-up sets
  // the Current User: to the `redirect` the sign-in was given, if any.
  beforeLoad: ({ context, location }) => {
    if (context.currentUser === null) return;

    const search = Schema.decodeSync(SignInSearch)(location.search);

    redirectNow({ href: redirectTarget(search.redirect) });
  },
  component: GuestLayout,
});
