import type { ReactElement } from "react";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@quack/ui/components/sidebar";
import { Link, Outlet, useMatchRoute } from "@tanstack/react-router";
import { BotIcon, KeyRoundIcon, MailIcon, SlidersHorizontalIcon, UserIcon } from "lucide-react";

import { PageContent, PageHeader } from "#/features/layout/index.ts";

export const sections = [
  { icon: UserIcon, label: "Profile", to: "/app/settings/profile" },
  { icon: MailIcon, label: "Email", to: "/app/settings/email" },
  { icon: KeyRoundIcon, label: "Password", to: "/app/settings/password" },
  { icon: SlidersHorizontalIcon, label: "Preferences", to: "/app/settings/preferences" },
  { icon: BotIcon, label: "AI Clients", to: "/app/settings/ai-clients" },
] as const;

/**
 * The pages of the settings, a section each, with the menu of the sections on their left. A phone, too narrow for
 * both, lists the sections on `/app/settings` instead (`SettingsHome`), and shows one at a time.
 */
export function SettingsLayout(): ReactElement {
  const matchRoute = useMatchRoute();
  const current = sections.find(({ to }) => matchRoute({ to }) !== false);
  const atHome = current === undefined;

  return (
    <>
      {atHome && <PageHeader title="Settings" />}
      {!atHome && <PageHeader title={current.label} trail={[{ label: "Settings" }]} back />}
      <PageContent className="max-w-4xl gap-6 md:flex-row md:gap-8">
        <nav aria-label="Settings" className="hidden md:block md:w-48 md:shrink-0">
          <SidebarMenu>
            {sections.map(({ to, label, icon: Icon }) => (
              <SidebarMenuItem key={to}>
                <SidebarMenuButton
                  render={<Link to={to} />}
                  isActive={matchRoute({ to }) !== false}
                >
                  <Icon />
                  <span>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <Outlet />
        </div>
      </PageContent>
    </>
  );
}
