import type { ReactElement } from "react";
import { createFileRoute, useRouteContext } from "@tanstack/react-router";
import { ListTodoIcon, SettingsIcon, ShieldIcon } from "lucide-react";

import { ButtonLink } from "#/components/button-link.tsx";
import { isAdmin } from "#/features/identity/index.ts";
import {
  SidebarLayout,
  SidebarLink,
  SidebarSection,
  Tab,
  TabBar,
} from "#/features/layout/index.ts";

function AppLayout(): ReactElement {
  const admin = isAdmin(useRouteContext({ from: "/_authenticated/app" }).currentUser);

  return (
    <SidebarLayout
      home="/app"
      nav={
        <>
          <SidebarSection>
            <SidebarLink to="/app" icon={<ListTodoIcon />} label="Todos" />
          </SidebarSection>
          {admin && (
            <SidebarSection className="mt-auto">
              <SidebarLink to="/admin" icon={<ShieldIcon />} label="Administration" />
            </SidebarSection>
          )}
        </>
      }
      tabBar={
        <TabBar>
          <Tab to="/app" exact icon={<ListTodoIcon />} label="Todos" />
          <Tab to="/app/settings" icon={<SettingsIcon />} label="Settings" />
        </TabBar>
      }
      // On a phone, an Admin reaches the administration from the top right of the page, out of the tabs of the app.
      headerActions={
        admin && (
          <ButtonLink
            to="/admin"
            variant="ghost"
            size="icon-sm"
            aria-label="Administration"
            className="-mr-1.5"
          >
            <ShieldIcon aria-hidden />
          </ButtonLink>
        )
      }
    />
  );
}

export const Route = createFileRoute("/_authenticated/app")({ component: AppLayout });
