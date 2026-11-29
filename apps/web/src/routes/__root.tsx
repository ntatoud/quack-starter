import { iconHref } from "@quack/brand/icon";
import appCss from "@quack/ui/globals.css?url";
import { createRootRouteWithContext } from "@tanstack/react-router";
import { usePreference } from "@ui-sdk/react/preferences";
import type { ReactNode } from "react";

import { currentUserQueryOptions } from "#/features/identity/index.ts";
import { NotFound, pageTitle, RootDocument } from "#/features/layout/index.ts";
import { usePreferences } from "#/features/preferences/index.ts";
import type { RouterContext } from "#/router.tsx";

function Document({ children }: { children: ReactNode }) {
  const preferences = usePreferences();

  return (
    <RootDocument
      colorScheme={usePreference(preferences.colorScheme).value}
      preferences={Object.values(preferences)}
    >
      {children}
    </RootDocument>
  );
}

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context }) => ({
    currentUser: await context.queryClient.query({
      ...currentUserQueryOptions,
      staleTime: "static",
    }),
  }),
  head: () => ({
    links: [
      { href: appCss, rel: "stylesheet" },
      { href: iconHref, rel: "icon", type: "image/svg+xml" },
    ],
    meta: [
      { content: "width=device-width, initial-scale=1, viewport-fit=cover", name: "viewport" },
      { title: pageTitle() },
    ],
  }),
  // On every page, not the consent page alone: a framed sign-in page would lead to it with no new response,
  // and the User would approve under a decoy what they cannot see.
  headers: () => ({ "Content-Security-Policy": "frame-ancestors 'none'" }),
  notFoundComponent: NotFound,
  shellComponent: Document,
});
