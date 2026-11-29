import { createFileRoute } from "@tanstack/react-router";
import { Option } from "effect";

import { signInLocation } from "#/features/identity/index.ts";
import { pageTitle } from "#/features/layout/index.ts";
import {
  authorizationParamsOf,
  ConsentPage,
  rememberedConsentRedirect,
} from "#/features/oauth/index.ts";
import { redirectNow } from "#/lib/redirect-now.ts";

// No `validateSearch`: the page reads the query as the AI Client wrote it (`searchStr`), since the router's
// parser would read a `state` of digits as a number.
export const Route = createFileRoute("/oauth/authorize")({
  beforeLoad: ({ context, location }) => {
    if (context.currentUser === null) redirectNow(signInLocation(location.href));

    return { currentUser: context.currentUser };
  },
  // In the browser: the check needs the Session cookie, which the API client has not in the server render.
  ssr: false,
  loader: async ({ context, location, preload }) => {
    // Approving issues a code: only a visit does it, never a link the pointer passes over.
    if (preload) return;

    const redirectTo = await rememberedConsentRedirect(
      context.queryClient,
      authorizationParamsOf(location.searchStr),
    );

    // The redirect URI is another origin: the router leaves the app for it.
    if (Option.isSome(redirectTo)) redirectNow({ href: redirectTo.value });
  },
  head: () => ({ meta: [{ title: pageTitle("Approve an AI Client") }] }),
  component: ConsentPage,
});
