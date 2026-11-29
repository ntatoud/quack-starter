import type { ReactElement } from "react";
import { useRouteContext } from "@tanstack/react-router";

import { ProfileForm } from "#/features/profile/lib/profile-form.tsx";
import { TimeZoneForm } from "#/features/time-zone/index.ts";

export function ProfileSettingsPage(): ReactElement {
  const { currentUser } = useRouteContext({ from: "/_authenticated/app/settings/profile" });

  return (
    <>
      <ProfileForm currentUser={currentUser} />
      <TimeZoneForm currentUser={currentUser} />
    </>
  );
}
