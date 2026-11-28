import { createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowLeftIcon, BookOpenIcon, UsersIcon } from "lucide-react";

import { isAdmin } from "#/features/identity/is-admin.ts";
import {
  SidebarExternalLink,
  SidebarLayout,
  SidebarLink,
  SidebarSection,
} from "#/features/layout/index.ts";

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: ({ context }) => {
    if (!isAdmin(context.currentUser)) throw redirect({ to: "/app" });
  },
  component: AdminLayout,
});

function AdminLayout() {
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
