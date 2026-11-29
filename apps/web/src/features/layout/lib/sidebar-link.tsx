import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@quack/ui/components/sidebar";
import { Link, useMatchRoute } from "@tanstack/react-router";
import type { LinkProps } from "@tanstack/react-router";
import { ArrowUpRightIcon } from "lucide-react";
import type { ReactNode, ReactElement } from "react";

export type LinkTarget = NonNullable<LinkProps["to"]>;

export function SidebarLink({
  to,
  icon,
  label,
}: Readonly<{
  to: LinkTarget;
  icon: ReactNode;
  label: string;
}>): ReactElement {
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={
          <Link
            to={to}
            onClick={() => {
              setOpenMobile(false);
            }}
          />
        }
        isActive={matchRoute({ to }) !== false}
        tooltip={label}
      >
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** A page the router does not serve, such as the API's docs behind the relay: it opens in a new tab. */
export function SidebarExternalLink({
  href,
  icon,
  label,
}: Readonly<{
  href: string;
  icon: ReactNode;
  label: string;
}>): ReactElement {
  const name = `${label}, opens in a new tab`;

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={<a href={href} target="_blank" rel="noreferrer" aria-label={name} />}
        tooltip={name}
      >
        {icon}
        <span>{label}</span>
        <ArrowUpRightIcon className="ml-auto text-sidebar-foreground/50" />
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
