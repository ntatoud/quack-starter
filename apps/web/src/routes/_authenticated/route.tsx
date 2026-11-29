import type { ReactElement } from "react";
import { createFileRoute, Outlet, useRouteContext } from "@tanstack/react-router";

import { signInLocation, UserMenu, useSetCurrentUser } from "#/features/identity/index.ts";
import { readSidebarOpen, SidebarFrame } from "#/features/layout/index.ts";
import { OnboardingDialog } from "#/features/onboarding/index.ts";
import { usePreferences, useSidebarSide } from "#/features/preferences/index.ts";
import { redirectNow } from "#/lib/redirect-now.ts";

/** Every page of a Current User, behind the onboarding until they have done it. */
function Authenticated(): ReactElement {
  const { currentUser, sidebarOpen } = useRouteContext({ from: "/_authenticated" });
  const setCurrentUser = useSetCurrentUser();
  const preferences = usePreferences();
  const sidebarSide = useSidebarSide();

  return (
    <SidebarFrame
      defaultOpen={sidebarOpen}
      side={sidebarSide}
      onSideChange={(side) => {
        preferences.sidebarSide.set(side);
      }}
      footer={<UserMenu currentUser={currentUser} sidebarSide={sidebarSide} />}
    >
      <Outlet />
      {currentUser.onboardedAt === null && (
        <OnboardingDialog email={currentUser.email} onOnboarded={setCurrentUser} />
      )}
    </SidebarFrame>
  );
}

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: ({ context, location }) => {
    if (context.currentUser === null) {
      redirectNow(signInLocation(location.href));
    }

    return { currentUser: context.currentUser, sidebarOpen: readSidebarOpen() };
  },
  component: Authenticated,
});
