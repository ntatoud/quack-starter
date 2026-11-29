import type { ReactElement } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeftIcon, BookOpenIcon, UsersIcon } from "lucide-react";

import { isAdmin } from "#/features/identity/index.ts";
import {
  SidebarExternalLink,
  SidebarLayout,
  SidebarLink,
  SidebarSection,
} from "#/features/layout/index.ts";
import { redirectNow } from "#/lib/redirect-now.ts";

function AdminLayout(): ReactElement {
  return (
    <SidebarLayout
      home="/admin"
      nav={
        <>
          <SidebarSection label="Administration">
            <SidebarLink to="/admin/users" icon={<UsersIcon />} label="Users" />
          </SidebarSection>
          <SidebarSection label="Developers" className="mt-auto">
            <SidebarExternalLink href="/api/docs" icon={<BookOpenIcon />} label="API docs" />
          </SidebarSection>
          <SidebarSection>
            <SidebarLink to="/app" icon={<ArrowLeftIcon />} label="Back to the app" />
          </SidebarSection>
        </>
      }
    />
  );
}

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: ({ context }) => {
    if (!isAdmin(context.currentUser)) redirectNow({ to: "/app" });
  },
  component: AdminLayout,
});
