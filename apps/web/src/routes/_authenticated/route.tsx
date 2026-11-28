import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { useSetCurrentUser } from "#/features/identity/current-user.ts";
import { signInLocation } from "#/features/identity/redirect-target.ts";
import { UserMenu } from "#/features/identity/user-menu.tsx";
import { readSidebarOpen, SidebarFrame } from "#/features/layout/index.ts";
import { OnboardingDialog } from "#/features/onboarding/onboarding-dialog.tsx";
import { usePreferences, useSidebarSide } from "#/features/preferences/preferences.ts";

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: ({ context, location }) => {
    if (context.currentUser === null) {
      throw redirect(signInLocation(location.href));
    }

    return { currentUser: context.currentUser, sidebarOpen: readSidebarOpen() };
  },
  component: Authenticated,
});

/** Every page of a Current User, behind the onboarding until they have done it. */
function Authenticated() {
  const { currentUser, sidebarOpen } = Route.useRouteContext();
  const setCurrentUser = useSetCurrentUser();
  const { sidebarSide } = usePreferences();

  return (
    <SidebarFrame
      defaultOpen={sidebarOpen}
      side={useSidebarSide()}
      onSideChange={(side) => sidebarSide.set(side)}
      footer={<UserMenu currentUser={currentUser} />}
    >
      <Outlet />
      {currentUser.onboardedAt === null && (
        <OnboardingDialog email={currentUser.email} onOnboarded={setCurrentUser} />
      )}
    </SidebarFrame>
  );
}
