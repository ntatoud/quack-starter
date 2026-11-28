import { iconHref } from "@quack/brand/icon";
import appCss from "@quack/ui/globals.css?url";
import { createRootRouteWithContext } from "@tanstack/react-router";
import { usePreference } from "@ui-sdk/react/preferences";
import type { ReactNode } from "react";

import { currentUserQueryOptions } from "#/features/identity/current-user.ts";
import { NotFound, pageTitle, RootDocument } from "#/features/layout/index.ts";
import { usePreferences } from "#/features/preferences/preferences.ts";
import type { RouterContext } from "#/router.tsx";

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context }) => {
    return { currentUser: await context.queryClient.ensureQueryData(currentUserQueryOptions) };
  },
  // On every page, not the consent page alone: a framed sign-in page would lead to it with no new response,
  // and the User would approve under a decoy what they cannot see.
  headers: () => ({ "Content-Security-Policy": "frame-ancestors 'none'" }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: pageTitle() },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: iconHref, type: "image/svg+xml" },
    ],
  }),
  notFoundComponent: NotFound,
  shellComponent: Document,
});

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
